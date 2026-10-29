const { Menu } = require('electron');

function installContextMenu(win) {
  win.webContents.on('context-menu', (_, params) => {
    const { editFlags: flags, isEditable } = params;
    const item = (role, label, enabled) => ({ id: `context-${role}`, role, label, enabled });
    const template = [];
    if (isEditable) {
      // Route history through the focused editor's keymap. Chromium's native
      // undo stack does not describe CodeMirror's transaction history.
      const historyItem = (id, label, key) => ({
        id: `context-${id}`, label, accelerator: `Ctrl+${key}`, registerAccelerator: false,
        click: () => {
          win.webContents.sendInputEvent({ type: 'keyDown', keyCode: key, modifiers: ['control'] });
          win.webContents.sendInputEvent({ type: 'keyUp', keyCode: key, modifiers: ['control'] });
        }
      });
      template.push(historyItem('undo', '撤销', 'Z'), historyItem('redo', '重做', 'Y'), { type: 'separator' });
      template.push(item('cut', '剪切', flags.canCut));
    }
    template.push(item('copy', '复制', flags.canCopy));
    if (isEditable) {
      template.push(item('paste', '粘贴', flags.canPaste), item('delete', '删除', flags.canDelete));
    }
    template.push({ type: 'separator' }, item('selectAll', '全选', flags.canSelectAll));
    Menu.buildFromTemplate(template).popup({ window: win });
  });
}

module.exports = { installContextMenu };
