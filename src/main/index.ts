import {
  app,
  shell,
  BrowserWindow,
  Menu,
  ipcMain,
  nativeImage,
  nativeTheme,
  dialog
} from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { getThemeSource, setThemeSource, getSettings, updateSettings } from './settings'
import type { ThemeSource, Settings, EntryInput } from '../shared/types'
import { openArchive } from './archive'
import { findFfmpeg } from './ffmpeg'
import { startMediaServer } from './media-server'
import { moveDataFolder } from './data-folder'

const iconPath = join(__dirname, '../../build/icon.png')

function createWindow(mediaBaseUrl: string): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    show: false,
    titleBarStyle: 'hiddenInset',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1c1815' : '#f5f1e8',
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

function send(channel: string): void {
  BrowserWindow.getFocusedWindow()?.webContents.send(channel)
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
        { role: 'selectAll' as const }
      ]
    },
    {
      label: 'Entry',
      submenu: [
        {
          label: 'Save',
          accelerator: 'CmdOrCtrl+S',
          click: () => send('menu:save')
        }
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' as const },
        { role: 'toggleDevTools' as const },
        { type: 'separator' as const },
        { role: 'resetZoom' as const },
        { role: 'zoomIn' as const },
        { role: 'zoomOut' as const },
        { type: 'separator' as const },
        { role: 'togglefullscreen' as const }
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
app.setName('Archive')
const dataDir = join(app.getPath('appData'), 'Archive')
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
app.setPath('userData', dataDir)

app.whenReady().then(async () => {
  electronApp.setAppUserModelId('com.archive.app')

  // Restore the user's theme choice before anything paints — nativeTheme
  // doesn't persist this itself across launches.
  nativeTheme.themeSource = getThemeSource()

  nativeTheme.on('updated', () => {
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send('theme:updated', { shouldUseDarkColors: nativeTheme.shouldUseDarkColors })
    }
  })

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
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
      ffmpegPath: findFfmpeg()
    })
  } catch (error) {
    // A failed migration rolls back and leaves the database as it was. Do
    // not run on a half-open archive.
    console.error('[archive] open failed', error)
    dialog.showErrorBox('Archive could not open its database', String(error))
    app.exit(1)
    return
  }

  const mediaServer = await startMediaServer(archive.media.serve)
  app.on('will-quit', () => void mediaServer.close())

  ipcMain.handle('app:getVersion', () => app.getVersion())
  ipcMain.handle('theme:get', () => ({
    themeSource: nativeTheme.themeSource,
    shouldUseDarkColors: nativeTheme.shouldUseDarkColors
  }))
  ipcMain.handle('theme:set', (_event, source: ThemeSource) => {
    nativeTheme.themeSource = source
    setThemeSource(source)
  })
  ipcMain.handle('settings:get', () => getSettings())
  ipcMain.handle('settings:update', (_event, patch: Partial<Settings>) => updateSettings(patch))
  ipcMain.handle('entries:list', (_event, folderId: number | null) => archive.entries.list(folderId))
  ipcMain.handle('entries:get', (_event, id: number) => archive.entries.get(id))
  ipcMain.handle('entries:create', (_event, input: EntryInput) => archive.entries.create(input))
  ipcMain.handle('entries:update', (_event, id: number, input: EntryInput) =>
    archive.entries.update(id, input)
  )
  ipcMain.handle('entries:updateBrainstorm', (_event, id: number, text: string) =>
    archive.entries.updateBrainstorm(id, text)
  )
  ipcMain.handle('entries:trash', (_event, id: number) => archive.entries.trash(id))
  ipcMain.handle('entries:restore', (_event, id: number) => archive.entries.restore(id))
  ipcMain.handle('entries:delete', (_event, id: number) => archive.entries.delete(id))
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
  ipcMain.handle('media:import', (_event, sourcePath: string) => archive.media.import(sourcePath))
  ipcMain.handle('folders:contextMenu', (event) => {
    return new Promise<'rename' | 'delete' | null>((resolve) => {
      let resolved = false
      const settle = (value: 'rename' | 'delete' | null): void => {
        if (resolved) return
        resolved = true
        resolve(value)
      }
      const menu = Menu.buildFromTemplate([
        { label: 'Rename', click: () => settle('rename') },
        { label: 'Delete', click: () => settle('delete') }
      ])
      menu.popup({
        window: BrowserWindow.fromWebContents(event.sender) ?? undefined,
        callback: () => settle(null)
      })
    })
  })

  buildMenu()
  createWindow(mediaServer.baseUrl)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(mediaServer.baseUrl)
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
