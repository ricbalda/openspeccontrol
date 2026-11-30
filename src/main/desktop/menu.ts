// desktop/menu.ts (Fase 4, tarea 4.6): the application menu — Archivo, Editar
// (roles: without them Cmd/Ctrl+C, V, X… do nothing in inputs, above all on
// macOS), Ver (DevTools only when unpackaged), Ventana and Ayuda. Actions the
// renderer must react to travel as ServerMsg { type: 'menu', action }.
//
// Ayuda placeholders — do NOT implement them here: Fase 5 wires 'demo-repo'
// (tarea 5.7) and 'open-data-folder' (tarea 5.8), Fase 6
// 'dependency-diagnostics' (tarea 6.4) and Fase 9 'check-updates' (tarea 9.4).
// Each phase replaces the dispatch in store.ts menuAction(); this menu only
// emits the action id.

import { app, Menu, shell, type MenuItemConstructorOptions } from 'electron'
import type { MenuAction, ServerMsg } from '@shared/protocol.ts'

export const APP_NAME = 'OpenSpecControl'
/** The appId electron-builder signs with (tarea 8.2); Windows notifications/taskbar need it. */
export const APP_USER_MODEL_ID = 'io.github.ricbalda.openspeccontrol'
export const REPO_URL = 'https://github.com/ricbalda/openspeccontrol'

/** Where menu clicks land: the main window, on the 'osc:server-msg' channel. */
export type MenuSender = (m: ServerMsg) => void

/** The template (exported for tests); `mac` defaults to the current platform. */
export function buildMenu(opts: {
  packaged: boolean
  send: MenuSender
  mac?: boolean
}): MenuItemConstructorOptions[] {
  const mac = opts.mac ?? process.platform === 'darwin'
  const emit = (action: MenuAction) => (): void => {
    opts.send({ type: 'menu', action })
  }

  const fileSubmenu: MenuItemConstructorOptions[] = [
    { label: 'Add Folder…', accelerator: 'CmdOrCtrl+O', click: emit('add-folder') },
    {
      label: 'Rescan Repositories',
      accelerator: 'CmdOrCtrl+Shift+R',
      click: emit('rescan-repos')
    },
    { type: 'separator' },
    // role quit: app.quit(), que pasa por el cierre seguro de la tarea 4.4
    { role: 'quit', label: mac ? `Quit ${APP_NAME}` : 'Quit' }
  ]

  const editSubmenu: MenuItemConstructorOptions[] = [
    { role: 'undo', label: 'Undo' },
    { role: 'redo', label: 'Redo' },
    { type: 'separator' },
    { role: 'cut', label: 'Cut' },
    { role: 'copy', label: 'Copy' },
    { role: 'paste', label: 'Paste' },
    { role: 'selectAll', label: 'Select All' }
  ]

  const viewSubmenu: MenuItemConstructorOptions[] = [{ role: 'reload', label: 'Reload' }]
  if (!opts.packaged) {
    // una build empaquetada no ofrece DevTools (spec desktop-shell)
    viewSubmenu.push({ role: 'toggleDevTools', label: 'Developer Tools' })
  }
  viewSubmenu.push(
    { type: 'separator' },
    { role: 'resetZoom', label: 'Actual Size' },
    { role: 'zoomIn', label: 'Zoom In' },
    { role: 'zoomOut', label: 'Zoom Out' },
    { type: 'separator' },
    { role: 'togglefullscreen', label: 'Toggle Full Screen' }
  )

  const windowSubmenu: MenuItemConstructorOptions[] = [
    { role: 'minimize', label: 'Minimize' },
    { role: 'zoom', label: 'Zoom' }
  ]
  if (mac) windowSubmenu.push({ role: 'front', label: 'Bring All to Front' })
  windowSubmenu.push({ type: 'separator' }, { role: 'close', label: 'Close' })

  const helpSubmenu: MenuItemConstructorOptions[] = [
    // Fase 5 · tarea 5.7: portar scripts/demo-repo.mjs a desktop/demo-repo.ts
    { label: 'Create Demo Repository…', click: emit('demo-repo') },
    // Fase 6 · tarea 6.4: tabla de herramientas (desktop/tools.ts)
    { label: 'Dependency Diagnostics', click: emit('dependency-diagnostics') },
    { type: 'separator' },
    // Fase 5 · tarea 5.8: shell.openPath(DATA_DIR)
    { label: 'Open Data Folder', click: emit('open-data-folder') },
    // Fase 9 · tarea 9.4: forzar la comprobación de actualizaciones
    { label: 'Check for Updates…', click: emit('check-updates') },
    { type: 'separator' },
    { label: 'Documentation (GitHub)', click: () => void shell.openExternal(REPO_URL) }
  ]

  const menus: MenuItemConstructorOptions[] = [
    { label: 'File', submenu: fileSubmenu },
    { label: 'Edit', submenu: editSubmenu },
    { label: 'View', submenu: viewSubmenu },
    { label: 'Window', submenu: windowSubmenu },
    { label: 'Help', submenu: helpSubmenu }
  ]
  if (!mac) return menus
  // macOS: el primer menú es el de la app (Acerca de, Servicios, Ocultar…, Salir)
  return [
    {
      label: APP_NAME,
      submenu: [
        { role: 'about', label: `About ${APP_NAME}` },
        { type: 'separator' },
        { role: 'services', label: 'Services' },
        { type: 'separator' },
        { role: 'hide', label: 'Hide' },
        { role: 'hideOthers', label: 'Hide Others' },
        { role: 'unhide', label: 'Show All' },
        { type: 'separator' },
        { role: 'quit', label: `Quit ${APP_NAME}` }
      ]
    },
    ...menus
  ]
}

/** Build the menu for this run and install it as the application menu. */
export function installAppMenu(send: MenuSender): void {
  Menu.setApplicationMenu(Menu.buildFromTemplate(buildMenu({ packaged: app.isPackaged, send })))
}
