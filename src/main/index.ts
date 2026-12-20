import {
  app,
  shell,
  BrowserWindow,
  Menu,
  clipboard,
  ipcMain,
  nativeImage,
  nativeTheme,
  dialog,
  systemPreferences
} from 'electron'
import { join, extname } from 'path'
import { tmpdir } from 'os'
import { randomUUID } from 'crypto'
import { rmSync, writeFileSync } from 'fs'
import { electronApp, is } from '@electron-toolkit/utils'
import { getThemeSource, setThemeSource, getSettings, updateSettings } from './settings'
import { menuTemplate, shortcutGroups } from './menu'
import type {
  AppearanceState,
  BodyFont,
  ConfirmOptions,
  EntryContent,
  EntryInput,
  EntrySort,
  LastOpen,
  PopupMenuItem,
  SearchScope,
  ThemeSource,
  TranscriptResult
} from '../shared/types'
import { openArchive } from './archive'
import { findFfmpeg } from './ffmpeg'
import { raiseLoudness } from './loudness'
import { transcribe } from './transcribe'
import { startMediaServer } from './media-server'
import { moveDataFolder } from './data-folder'

const iconPath = join(__dirname, '../../build/icon.png')

// The file types the media library imports (see media.ts).
const MEDIA_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'avif', 'mp4', 'mov', 'webm', 'm4v']

// How long a closing window or a quitting app waits for the renderer to save.
const FLUSH_TIMEOUT_MS = 2000

// Asks a window's renderer to save every pending edit (the entry body and the
// brainstorm), and resolves when it reports back, or after a short timeout
// so a hung renderer cannot block quit.
function flushWindow(win: BrowserWindow): Promise<void> {
  if (win.isDestroyed() || win.webContents.isDestroyed()) return Promise.resolve()
  const id = randomUUID()
  return new Promise<void>((resolve) => {
    const done = (): void => {
      clearTimeout(timer)
      ipcMain.removeListener('app:flushed', onFlushed)
      resolve()
    }
    const onFlushed = (_event: Electron.IpcMainEvent, flushedId: string): void => {
      if (flushedId === id) done()
    }
    const timer = setTimeout(() => {
      console.warn('[autosave] the renderer did not report its flush in time')
      done()
    }, FLUSH_TIMEOUT_MS)
    ipcMain.on('app:flushed', onFlushed)
    win.webContents.send('app:flush', id)
  })
}

// Only the main window has edits to save; the Settings window saves each
// change at once.
function flushAllWindows(): Promise<void> {
  return mainWindow ? flushWindow(mainWindow) : Promise.resolve()
}

// App shortcuts the main process takes before the page sees them; see
// browser-window-created. Each sends the same channel as its menu item.
const APP_KEYS: Record<string, string> = {
  f: 'menu:find',
  k: 'menu:quick-open'
}
// The same, with Shift held too.
const APP_SHIFT_KEYS: Record<string, string> = {
  n: 'menu:new-thought'
}

// Set once the renderers have saved for a quit; the quit then goes ahead.
let readyToQuit = false

// The one main window (Archive has one), or null after it closes.
let mainWindow: BrowserWindow | null = null

function createWindow(mediaBaseUrl: string, onFlushed: () => void): BrowserWindow {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    show: false,
    titleBarStyle: 'hiddenInset',
    // Center the traffic lights in the 52px toolbar row.
    trafficLightPosition: { x: 20, y: 18 },
    // The sidebar is see-through: the page paints no background there, so the
    // window's sidebar vibrancy shows. The other panes paint their own.
    vibrancy: 'sidebar',
    visualEffectState: 'followWindow',
    backgroundColor: '#00000000',
    icon: nativeImage.createFromPath(iconPath),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      // The preload reads this to build media URLs.
      additionalArguments: [`--media-base-url=${mediaBaseUrl}`]
    }
  })

  win.on('ready-to-show', () => {
    win.show()
  })

  win.on('leave-full-screen', () => {
    if (!focusFullScreen) return
    focusFullScreen = false
    win.webContents.send('menu:exit-focus')
  })

  // Closing the window (Cmd+W) leaves the open entry: save first, then end
  // the editing sessions. A quit has already saved, so it closes at once.
  let readyToClose = false
  win.on('close', (event) => {
    if (readyToClose || readyToQuit) return
    event.preventDefault()
    void flushWindow(win).then(() => {
      onFlushed()
      readyToClose = true
      win.close()
    })
  })

  // A file dropped outside the editor would replace the page. Links open in
  // the browser through the window open handler instead.
  win.webContents.on('will-navigate', (event) => event.preventDefault())

  win.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  mainWindow = win
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
  })
  return win
}

// The macOS accent color as #rrggbb. getAccentColor returns RRGGBBAA.
function accentColor(): string {
  try {
    return `#${systemPreferences.getAccentColor().slice(0, 6)}`
  } catch {
    return '#007aff'
  }
}

function appearanceState(): AppearanceState {
  return {
    themeSource: nativeTheme.themeSource,
    dark: nativeTheme.shouldUseDarkColors,
    accent: accentColor(),
    bodyFont: getSettings().bodyFont
  }
}

// Pushes the theme, accent, and body font to every window (the main window
// and Settings). macOS reports an accent change
// through a distributed notification; the theme through nativeTheme.
function broadcastAppearance(): void {
  const state = appearanceState()
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('appearance:updated', state)
  }
}

function setTheme(source: ThemeSource): void {
  nativeTheme.themeSource = source
  setThemeSource(source)
  broadcastAppearance()
}

function setBodyFont(bodyFont: BodyFont): void {
  updateSettings({ bodyFont })
  broadcastAppearance()
}

// What the View and Format menus show. The renderer reports each change.
const menuState = {
  sidebarHidden: false,
  inspectorOpen: false,
  focusMode: false,
  editorFocused: false,
  canResetNow: false
}

// Focus mode fills the screen: entering it enters full screen, and leaving
// it leaves the full screen it entered. A window already in full screen
// stays there. Leaving full screen another way (the green button, Fn+F)
// ends Focus mode too, through 'leave-full-screen' in createWindow.
let focusFullScreen = false

function setFocusFullScreen(on: boolean): void {
  const win = mainWindow
  if (!win || win.isDestroyed()) return
  if (on && !win.isFullScreen()) {
    focusFullScreen = true
    win.setFullScreen(true)
  } else if (!on && focusFullScreen) {
    focusFullScreen = false
    if (win.isFullScreen()) win.setFullScreen(false)
  }
}

function setMenuState(patch: Partial<typeof menuState>): void {
  const before = JSON.stringify(menuState)
  Object.assign(menuState, patch)
  if (JSON.stringify(menuState) !== before) buildMenu()
}

// A menu command: Settings and full screen act here; the others go to the
// main window's renderer. A command chosen while the Settings window is in
// front brings the main window forward first, except a Format command (the
// Format items are disabled then).
function runCommand(id: string): void {
  if (id === 'settings') {
    openSettings()
    return
  }
  const win = mainWindow
  if (!win || win.isDestroyed()) return
  if (id === 'full-screen') {
    win.setFullScreen(!win.isFullScreen())
    return
  }
  if (id.startsWith('format:')) {
    win.webContents.send('menu:format', id.slice('format:'.length))
    return
  }
  if (!win.isFocused()) win.focus()
  win.webContents.send(`menu:${id}`)
}

function buildMenu(): void {
  const template = menuTemplate(
    { isMac: process.platform === 'darwin', appName: app.name, dev: is.dev, ...menuState },
    runCommand
  )
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

// The Settings window: one small window with a General tab. A second
// Cmd+, brings it forward. It loads the same page with #settings, and the
// preload gives it only the appearance API (see preload/index.ts).
let settingsWindow: BrowserWindow | null = null

function openSettings(): void {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.show()
    settingsWindow.focus()
    return
  }
  const win = new BrowserWindow({
    width: 480,
    height: 220,
    useContentSize: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    title: 'General',
    titleBarStyle: 'hidden',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1e1e' : '#ffffff',
    icon: nativeImage.createFromPath(iconPath),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      additionalArguments: ['--archive-window=settings']
    }
  })
  settingsWindow = win
  win.on('ready-to-show', () => win.show())
  win.on('closed', () => {
    if (settingsWindow === win) settingsWindow = null
  })
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#settings`)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'settings' })
  }
}

// The data folder is ~/Library/Application Support/Archive. Before the rename
// it was .../field-notes, so move it one time. This runs before app ready,
// so nothing has opened either folder yet.
//
// For development and tests, ARCHIVE_DATA_DIR names another data folder. The
// app then uses it as is and never moves the legacy folder.
app.setName('Archive')
const dataDirOverride = process.env['ARCHIVE_DATA_DIR']
const dataDir = dataDirOverride || join(app.getPath('appData'), 'Archive')
if (dataDirOverride) {
  console.log(`[data-folder] ARCHIVE_DATA_DIR: ${dataDir}`)
} else {
  const legacyDataDir = join(app.getPath('appData'), 'field-notes')
  try {
    const move = moveDataFolder(legacyDataDir, dataDir)
    console.log(`[data-folder] ${move}: ${legacyDataDir} -> ${dataDir}`)
  } catch (error) {
    // Do not start on an empty folder: the next launch would see both folders
    // and never move the old data.
    console.error(`[data-folder] move failed: ${legacyDataDir} -> ${dataDir}`, error)
    dialog.showErrorBox('Archive could not move its data folder', `${legacyDataDir}\n\n${String(error)}`)
    app.exit(1)
  }
}
app.setPath('userData', dataDir)

app.whenReady().then(async () => {
  electronApp.setAppUserModelId('com.archive.app')

  // Restore the user's theme choice before anything paints — nativeTheme
  // doesn't persist this itself across launches.
  nativeTheme.themeSource = getThemeSource()
  menuState.inspectorOpen = getSettings().inspectorOpen
  // About Archive: the native panel, with the app's version.
  app.setAboutPanelOptions({
    applicationName: 'Archive',
    applicationVersion: app.getVersion(),
    version: '',
    iconPath
  })

  nativeTheme.on('updated', broadcastAppearance)
  // Windows and Linux report accent changes here; macOS posts a distributed
  // notification instead.
  systemPreferences.on('accent-color-changed', broadcastAppearance)
  if (process.platform === 'darwin') {
    systemPreferences.subscribeNotification('AppleColorPreferencesChangedNotification', () =>
      broadcastAppearance()
    )
  }

  // The toolkit's optimizer.watchWindowShortcuts blocks Opt+Cmd+I in a
  // packaged app, which is the inspector shortcut here. This keeps its other
  // rules: F12 opens the developer tools in development, and a packaged app
  // does not reload on Cmd+R.
  app.on('browser-window-created', (_, window) => {
    window.webContents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return
      // Find (Cmd+F), Quick Open (Cmd+K), and New Thought (Shift+Cmd+N) act
      // on the app, not the focused field. The page sees a key before the
      // menu does, so the editor could take it; this sends the menu command
      // before the page sees the key.
      const command = input.meta && !input.control && !input.alt
      const keys = input.shift ? APP_SHIFT_KEYS : APP_KEYS
      const appKey = command ? keys[input.key.toLowerCase()] : undefined
      if (appKey) {
        event.preventDefault()
        // From the Settings window too: the command is for the main window.
        runCommand(appKey.slice('menu:'.length))
        return
      }
      if (is.dev && input.code === 'F12') {
        window.webContents.toggleDevTools()
        event.preventDefault()
      } else if (!is.dev && input.code === 'KeyR' && (input.control || input.meta)) {
        event.preventDefault()
      }
    })
  })

  if (is.dev && process.platform === 'darwin') {
    app.dock?.setIcon(nativeImage.createFromPath(iconPath))
  }

  // Open the archive once, in the same data folder as before: the SQLite
  // database and media files live under userData.
  const userDataDir = app.getPath('userData')
  const ffmpegPath = findFfmpeg()
  let archive: ReturnType<typeof openArchive>
  try {
    archive = openArchive({
      db: join(userDataDir, 'blog.db'),
      mediaDir: join(userDataDir, 'media'),
      ffmpegPath
    })
  } catch (error) {
    // A failed migration rolls back and leaves the database as it was. Do
    // not run on a half-open archive.
    console.error('[archive] open failed', error)
    dialog.showErrorBox('Archive could not open its database', String(error))
    app.exit(1)
    return
  }

  // Upkeep at launch: end any editing session a crash left open, thin old
  // snapshots, and purge entries 30 days in Recently Deleted (the purge then
  // sweeps their media). While the app runs, end idle sessions each minute,
  // and prune and purge again once a day.
  const dailyUpkeep = (): void => {
    archive.entries.pruneSnapshots()
    const purged = archive.entries.purgeTrash()
    if (purged > 0) console.log(`[trash] purged ${purged} entries deleted more than 30 days ago`)
  }
  archive.entries.endAllSessions()
  dailyUpkeep()
  let lastDaily = Date.now()
  const upkeep = setInterval(() => {
    archive.entries.endIdleSessions()
    if (Date.now() - lastDaily >= 24 * 60 * 60 * 1000) {
      lastDaily = Date.now()
      dailyUpkeep()
    }
  }, 60 * 1000)

  // Quit (Cmd+Q, the Dock, logout): hold the quit until each renderer saves
  // its pending edits, then end the editing sessions and quit for real.
  app.on('before-quit', (event) => {
    if (readyToQuit) return
    event.preventDefault()
    void flushAllWindows().then(() => {
      archive.entries.endAllSessions()
      clearInterval(upkeep)
      readyToQuit = true
      app.quit()
    })
  })
  const endSessions = (): void => archive.entries.endAllSessions()

  const mediaServer = await startMediaServer(archive.media)
  app.on('will-quit', () => void mediaServer.close())

  ipcMain.handle('appearance:get', () => appearanceState())
  ipcMain.handle('theme:set', (_event, source: ThemeSource) => setTheme(source))
  ipcMain.handle('bodyFont:set', (_event, bodyFont: BodyFont) => setBodyFont(bodyFont))
  ipcMain.handle('settings:get', () => getSettings())
  ipcMain.handle('entries:list', (_event, folderId: number | null, sort?: EntrySort) =>
    archive.entries.list(folderId, sort)
  )
  ipcMain.handle('entries:search', (_event, query: string, scope: SearchScope, sort?: EntrySort) =>
    archive.entries.search(query, scope, sort)
  )
  ipcMain.handle('entries:listTrashed', () => archive.entries.listTrashed())
  ipcMain.handle('entries:get', (_event, id: number) => archive.entries.get(id))
  ipcMain.handle('entries:openNow', () => archive.entries.openNow())
  ipcMain.handle('entries:resetNow', (_event, name: string) => archive.entries.resetNow(name))
  ipcMain.handle('entries:create', (_event, input: EntryInput) => archive.entries.create(input))
  ipcMain.handle('entries:updateContent', (_event, id: number, content: EntryContent) =>
    archive.entries.updateContent(id, content)
  )
  ipcMain.handle('entries:endSession', (_event, id: number) => archive.entries.endSession(id))
  ipcMain.handle('entries:createCheckpoint', (_event, id: number, name: string) =>
    archive.entries.createCheckpoint(id, name)
  )
  ipcMain.handle('entries:moveToFolder', (_event, id: number, folderId: number | null) =>
    archive.entries.moveToFolder(id, folderId)
  )
  ipcMain.handle('entries:updateBrainstorm', (_event, id: number, text: string) =>
    archive.entries.updateBrainstorm(id, text)
  )
  ipcMain.handle('entries:moveEntries', (_event, ids: number[], folderId: number | null) =>
    archive.entries.moveEntries(ids, folderId)
  )
  ipcMain.handle('entries:trashEntries', (_event, ids: number[]) => archive.entries.trashEntries(ids))
  ipcMain.handle('entries:restoreEntries', (_event, ids: number[]) =>
    archive.entries.restoreEntries(ids)
  )
  ipcMain.handle('entries:deleteEntries', (_event, ids: number[]) => archive.entries.deleteEntries(ids))
  ipcMain.handle('entries:duplicate', (_event, id: number) => archive.entries.duplicate(id))
  ipcMain.handle('entries:listRevisions', (_event, entryId: number) =>
    archive.entries.listRevisions(entryId)
  )
  ipcMain.handle('entries:getRevision', (_event, entryId: number, revisionId: number) =>
    archive.entries.getRevision(entryId, revisionId)
  )
  ipcMain.handle('entries:revertToRevision', (_event, entryId: number, revisionId: number) =>
    archive.entries.revertToRevision(entryId, revisionId)
  )
  ipcMain.handle('folders:list', () => archive.entries.listFolders())
  ipcMain.handle('folders:create', (_event, name: string) => archive.entries.createFolder(name))
  ipcMain.handle('folders:rename', (_event, id: number, name: string) =>
    archive.entries.renameFolder(id, name)
  )
  ipcMain.handle('folders:delete', (_event, id: number) => archive.entries.deleteFolder(id))
  ipcMain.handle('folders:reorder', (_event, orderedIds: number[]) =>
    archive.entries.reorderFolders(orderedIds)
  )
  ipcMain.handle('thoughts:list', () => archive.entries.listThoughts())
  ipcMain.handle('thoughts:create', (_event, text: string) => archive.entries.createThought(text))
  ipcMain.handle('thoughts:count', () => archive.entries.countThoughts())
  ipcMain.handle('thoughts:update', (_event, id: number, text: string) =>
    archive.entries.updateThought(id, text)
  )
  ipcMain.handle('thoughts:delete', (_event, ids: number[]) => archive.entries.deleteThoughts(ids))
  ipcMain.handle('thoughts:promote', (_event, id: number, folderId: number | null) =>
    archive.entries.promoteThought(id, folderId)
  )
  // Each import also starts its strip thumbnail, so it is ready when shown.
  const importMedia = (sourcePath: string): ReturnType<typeof archive.media.import> => {
    const imported = archive.media.import(sourcePath)
    void archive.media.thumbnail(imported.fileName)
    return imported
  }
  ipcMain.handle('media:import', (_event, sourcePath: string) => importMedia(sourcePath))
  // Pasted media with no file on disk (a copied screenshot): write the bytes
  // to a temporary file and import that, so the same path runs.
  ipcMain.handle('media:importData', (_event, name: string, data: Uint8Array) => {
    const temp = join(tmpdir(), `archive-paste-${randomUUID()}${extname(name).toLowerCase()}`)
    writeFileSync(temp, data)
    try {
      return importMedia(temp)
    } finally {
      rmSync(temp, { force: true })
    }
  })
  // A video from the Record Video sheet: raised to a normal loudness first.
  // If that fails, the recording is imported as it is.
  ipcMain.handle('media:importRecording', async (_event, name: string, data: Uint8Array) => {
    const ext = extname(name).toLowerCase()
    const temp = join(tmpdir(), `archive-recording-${randomUUID()}${ext}`)
    const louder = join(tmpdir(), `archive-recording-${randomUUID()}${ext}`)
    try {
      writeFileSync(temp, data)
      const raised =
        ffmpegPath !== null &&
        (await raiseLoudness(ffmpegPath, temp, louder).catch((error) => {
          console.error('[record] could not raise the loudness:', error)
          return false
        }))
      return importMedia(raised ? louder : temp)
    } finally {
      rmSync(temp, { force: true })
      rmSync(louder, { force: true })
    }
  })
  // The strip's "+" tile: an Open panel for images and videos, as a sheet.
  ipcMain.handle('media:choose', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const options: Electron.OpenDialogOptions = {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Images and Videos', extensions: MEDIA_EXTENSIONS }]
    }
    const { canceled, filePaths } = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    return canceled ? [] : filePaths
  })
  // A video's length for the strip badge (null when unknown). Makes the
  // thumbnail too, if it is not cached yet.
  ipcMain.handle('media:info', async (_event, fileName: string) => {
    const thumb = await archive.media.thumbnail(fileName)
    return { duration: thumb?.duration ?? null }
  })
  ipcMain.handle('media:transcribe', (_event, fileName: string): Promise<TranscriptResult> | TranscriptResult => {
    const path = archive.media.filePath(fileName)
    if (!path) return { error: 'The video file is missing.' }
    return transcribe(path, ffmpegPath, join(userDataDir, 'models'))
  })
  ipcMain.handle('media:showInFinder', (_event, fileName: string) => {
    const path = archive.media.filePath(fileName)
    if (path) shell.showItemInFolder(path)
  })
  // Copy: an image as image data; a video as its file, as Finder copies it.
  ipcMain.handle('media:copy', (_event, fileName: string) => {
    const path = archive.media.filePath(fileName)
    if (!path) return
    const image = /\.(jpe?g|png|gif|webp|heic|avif)$/i.test(fileName) ? nativeImage.createFromPath(path) : null
    if (image && !image.isEmpty()) {
      clipboard.writeImage(image)
    } else {
      clipboard.writeBuffer('public.file-url', Buffer.from(`file://${encodeURI(path)}`))
    }
  })
  ipcMain.handle('view:setFocusMode', (_event, on: boolean) => {
    setMenuState({ focusMode: on })
    setFocusFullScreen(on)
  })
  ipcMain.handle('view:setSidebarHidden', (_event, hidden: boolean) => setMenuState({ sidebarHidden: hidden }))
  ipcMain.handle('view:setEditorFocused', (_event, focused: boolean) => setMenuState({ editorFocused: focused }))
  ipcMain.handle('view:setCanResetNow', (_event, can: boolean) => setMenuState({ canResetNow: can }))
  ipcMain.handle('help:shortcuts', () =>
    shortcutGroups(
      menuTemplate({ isMac: process.platform === 'darwin', appName: app.name, dev: false, ...menuState }, () => {})
    )
  )
  // The renderer reports the sidebar selection and the open entry on each
  // change; the next launch reopens them.
  ipcMain.handle('view:setLastOpen', (_event, lastOpen: LastOpen) => {
    updateSettings({ lastOpen })
  })
  ipcMain.handle('view:setInspectorOpen', (_event, open: boolean) => {
    updateSettings({ inspectorOpen: open })
    setMenuState({ inspectorOpen: open })
  })
  // A native menu at the mouse: resolves to the id of the clicked item, or
  // null when the menu closes with no choice.
  ipcMain.handle('menu:popup', (event, items: PopupMenuItem[]) => {
    return new Promise<string | null>((resolve) => {
      const build = (list: PopupMenuItem[]): Electron.MenuItemConstructorOptions[] =>
        list.map((item): Electron.MenuItemConstructorOptions => {
          if (item.type === 'separator') return { type: 'separator' }
          if (item.type === 'submenu') {
            return { label: item.label, enabled: item.enabled ?? true, submenu: build(item.items) }
          }
          return {
            label: item.label,
            type: item.checked === undefined ? 'normal' : 'checkbox',
            checked: item.checked,
            enabled: item.enabled ?? true,
            click: () => resolve(item.id)
          }
        })
      const menu = Menu.buildFromTemplate(build(items))
      menu.popup({
        window: BrowserWindow.fromWebContents(event.sender) ?? undefined,
        // On macOS the close callback can run before the click handler, so
        // let a click that is on its way win. A resolved promise ignores the
        // later call.
        callback: () => setTimeout(() => resolve(null), 100)
      })
    })
  })
  // A confirmation attached to the window, which macOS shows as a sheet.
  ipcMain.handle('dialog:confirm', async (event, options: ConfirmOptions) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const box: Electron.MessageBoxOptions = {
      type: 'warning',
      message: options.message,
      detail: options.detail,
      buttons: [options.confirmLabel, 'Cancel'],
      defaultId: 0,
      cancelId: 1
    }
    const { response } = win ? await dialog.showMessageBox(win, box) : await dialog.showMessageBox(box)
    return response === 0
  })

  buildMenu()
  createWindow(mediaServer.baseUrl, endSessions)

  app.on('activate', () => {
    if (!mainWindow) createWindow(mediaServer.baseUrl, endSessions)
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
