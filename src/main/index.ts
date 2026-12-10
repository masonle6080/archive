import {
  app,
  shell,
  BrowserWindow,
  Menu,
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
import type {
  AppearanceState,
  ConfirmOptions,
  EntryContent,
  EntryInput,
  EntrySort,
  LastOpen,
  PopupMenuItem,
  SearchScope,
  Settings,
  ThemeSource
} from '../shared/types'
import { openArchive } from './archive'
import { findFfmpeg } from './ffmpeg'
import { startMediaServer } from './media-server'
import { moveDataFolder } from './data-folder'

const iconPath = join(__dirname, '../../build/icon.png')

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

function flushAllWindows(): Promise<void> {
  return Promise.all(BrowserWindow.getAllWindows().map(flushWindow)).then(() => undefined)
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

function createWindow(mediaBaseUrl: string, onFlushed: () => void): BrowserWindow {
  const mainWindow = new BrowserWindow({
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

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  // Closing the window (Cmd+W) leaves the open entry: save first, then end
  // the editing sessions. A quit has already saved, so it closes at once.
  let readyToClose = false
  mainWindow.on('close', (event) => {
    if (readyToClose || readyToQuit) return
    event.preventDefault()
    void flushWindow(mainWindow).then(() => {
      onFlushed()
      readyToClose = true
      mainWindow.close()
    })
  })

  // A file dropped outside the editor would replace the page. Links open in
  // the browser through the window open handler instead.
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault())

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return mainWindow
}

// Menu commands go to the focused window; with none (the app is not
// active), to the main window.
function send(channel: string): void {
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  win?.webContents.send(channel)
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
    accent: accentColor()
  }
}

// Pushes the theme and accent to every window. macOS reports an accent change
// through a distributed notification; the theme through nativeTheme.
function broadcastAppearance(): void {
  const state = appearanceState()
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('appearance:updated', state)
  }
}

// Focus mode hides the sidebar, list, and inspector. The renderer owns the
// state and reports it, so the View menu item can say Enter or Exit.
let focusMode = false

// The inspector's open state. The renderer owns it and reports each change;
// it is saved in settings, so it survives a restart.
let inspectorOpen = false

function setTheme(source: ThemeSource): void {
  nativeTheme.themeSource = source
  setThemeSource(source)
  buildMenu()
  broadcastAppearance()
}

function buildMenu(): void {
  const isMac = process.platform === 'darwin'

  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const }
            ]
          }
        ]
      : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'New Entry',
          accelerator: 'CmdOrCtrl+N',
          click: () => send('menu:new-entry')
        },
        {
          label: 'New Thought',
          accelerator: 'CmdOrCtrl+Shift+N',
          click: () => send('menu:new-thought')
        },
        {
          label: 'Today',
          accelerator: 'CmdOrCtrl+T',
          click: () => send('menu:today')
        },
        { type: 'separator' as const },
        // Autosave saves on its own; Save only flushes the pending save.
        {
          label: 'Save',
          accelerator: 'CmdOrCtrl+S',
          click: () => send('menu:save')
        },
        {
          label: 'Create Checkpoint…',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => send('menu:checkpoint')
        },
        { type: 'separator' as const },
        isMac ? { role: 'close' as const } : { role: 'quit' as const }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' as const },
        { role: 'redo' as const },
        { type: 'separator' as const },
        { role: 'cut' as const },
        { role: 'copy' as const },
        { role: 'paste' as const },
        { role: 'selectAll' as const },
        { type: 'separator' as const },
        // Find filters the entry list (#16), also from the editor. Find in
        // the open entry is not built.
        {
          label: 'Find',
          submenu: [
            {
              label: 'Find…',
              accelerator: 'CmdOrCtrl+F',
              click: () => send('menu:find')
            }
          ]
        }
      ]
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Appearance',
          submenu: (['system', 'light', 'dark'] as const).map((source) => ({
            label: source === 'system' ? 'System' : source === 'light' ? 'Light' : 'Dark',
            type: 'radio' as const,
            checked: nativeTheme.themeSource === source,
            click: () => setTheme(source)
          }))
        },
        { type: 'separator' as const },
        // Shift+Cmd+K is the editor's link field, so Cmd+K stays free.
        {
          label: 'Quick Open…',
          accelerator: 'CmdOrCtrl+K',
          click: () => send('menu:quick-open')
        },
        { type: 'separator' as const },
        {
          label: inspectorOpen ? 'Hide Inspector' : 'Show Inspector',
          accelerator: 'Alt+CmdOrCtrl+I',
          click: () => send('menu:toggle-inspector')
        },
        {
          label: focusMode ? 'Exit Focus' : 'Enter Focus',
          accelerator: 'Ctrl+Cmd+F',
          click: () => send('menu:toggle-focus')
        },
        // Ctrl+Cmd+F is Focus, so full screen has no shortcut here; the
        // green window button and Fn+F still work.
        {
          label: 'Toggle Full Screen',
          click: (_item, win) => {
            if (win instanceof BrowserWindow) win.setFullScreen(!win.isFullScreen())
          }
        },
        { type: 'separator' as const },
        { role: 'reload' as const },
        // Opt+Cmd+I is the inspector, so the developer tools move to Opt+Cmd+J.
        { role: 'toggleDevTools' as const, accelerator: 'Alt+CmdOrCtrl+J' },
        { type: 'separator' as const },
        { role: 'resetZoom' as const },
        { role: 'zoomIn' as const },
        { role: 'zoomOut' as const }
      ]
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' as const }, { role: 'zoom' as const }]
    }
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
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
  inspectorOpen = getSettings().inspectorOpen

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
        window.webContents.send(appKey)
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
  let archive: ReturnType<typeof openArchive>
  try {
    archive = openArchive({
      db: join(userDataDir, 'blog.db'),
      mediaDir: join(userDataDir, 'media'),
      ffmpegPath: findFfmpeg(),
      // Today's titles follow the system's region format, not the UI language.
      locale: app.getSystemLocale()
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

  const mediaServer = await startMediaServer(archive.media.serve)
  app.on('will-quit', () => void mediaServer.close())

  ipcMain.handle('app:getVersion', () => app.getVersion())
  ipcMain.handle('appearance:get', () => appearanceState())
  ipcMain.handle('theme:set', (_event, source: ThemeSource) => setTheme(source))
  ipcMain.handle('settings:get', () => getSettings())
  ipcMain.handle('settings:update', (_event, patch: Partial<Settings>) => updateSettings(patch))
  ipcMain.handle('entries:list', (_event, folderId: number | null, sort?: EntrySort) =>
    archive.entries.list(folderId, sort)
  )
  ipcMain.handle('entries:search', (_event, query: string, scope: SearchScope, sort?: EntrySort) =>
    archive.entries.search(query, scope, sort)
  )
  ipcMain.handle('entries:listTrashed', () => archive.entries.listTrashed())
  ipcMain.handle('entries:get', (_event, id: number) => archive.entries.get(id))
  ipcMain.handle('entries:listJournal', (_event, sort?: EntrySort) =>
    archive.entries.listJournal(sort)
  )
  ipcMain.handle('entries:openToday', () => archive.entries.openToday())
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
  ipcMain.handle('media:import', (_event, sourcePath: string) => archive.media.import(sourcePath))
  // Pasted media with no file on disk (a copied screenshot): write the bytes
  // to a temporary file and import that, so the same path runs.
  ipcMain.handle('media:importData', (_event, name: string, data: Uint8Array) => {
    const temp = join(tmpdir(), `archive-paste-${randomUUID()}${extname(name).toLowerCase()}`)
    writeFileSync(temp, data)
    try {
      return archive.media.import(temp)
    } finally {
      rmSync(temp, { force: true })
    }
  })
  ipcMain.handle('view:setFocusMode', (_event, on: boolean) => {
    focusMode = on
    buildMenu()
  })
  // The renderer reports the sidebar selection and the open entry on each
  // change; the next launch reopens them.
  ipcMain.handle('view:setLastOpen', (_event, lastOpen: LastOpen) => {
    updateSettings({ lastOpen })
  })
  ipcMain.handle('view:setInspectorOpen', (_event, open: boolean) => {
    inspectorOpen = open
    updateSettings({ inspectorOpen: open })
    buildMenu()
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
    if (BrowserWindow.getAllWindows().length === 0) createWindow(mediaServer.baseUrl, endSessions)
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
