import { EditorState, Compartment } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, drawSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { defaultHighlightStyle, syntaxHighlighting, bracketMatching, indentOnInput } from '@codemirror/language';
import { search, searchKeymap, openSearchPanel } from '@codemirror/search';

export interface EditorHandle {
  setText(text: string): void;
  setTheme(dark: boolean): void;
  readonly scrollElement: HTMLElement;
  lineTops(lines: number[]): number[];
  find(): void;
  focus(): void;
  destroy(): void;
}
export function createEditor(host: HTMLElement, options: {
  text: string; dark: boolean;
  onChange(text: string): void;
  onSelection(line: number, col: number): void;
  onLayout(): void;
}): EditorHandle {
  const themeConfig = new Compartment(); let dark = options.dark;
  const theme = () => EditorView.theme({
    '&': { color: dark ? '#dce2e8' : '#34404b', backgroundColor: dark ? '#1c2229' : '#fbfcfd' },
    '.cm-content': { caretColor: '#488a77' },
    '.cm-gutters': { backgroundColor: dark ? '#1c2229' : '#fbfcfd', color: '#939da8', border: 'none' },
    '.cm-activeLine': { backgroundColor: dark ? '#ffffff05' : '#4e7f6e06' },
    '.cm-selectionBackground': { backgroundColor: '#89bba64a !important' },
    '&.cm-focused': { outline: 'none' }
  }, { dark });
  const makeState = (text: string) => EditorState.create({ doc: text, extensions: [
    lineNumbers(), history(), drawSelection(), highlightActiveLine(), indentOnInput(), bracketMatching(),
    markdown(), syntaxHighlighting(defaultHighlightStyle), search({ top: true }),
    keymap.of([...searchKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]), EditorView.lineWrapping,
    themeConfig.of(theme()),
    EditorView.updateListener.of(update => {
      if (update.geometryChanged || update.viewportChanged) options.onLayout();
      if (update.docChanged) options.onChange(update.state.doc.toString());
      if (update.selectionSet || update.docChanged) {
        const pos = update.state.selection.main.head; const row = update.state.doc.lineAt(pos);
        options.onSelection(row.number, pos - row.from + 1);
      }
    })
  ] });
  const view = new EditorView({ state: makeState(options.text), parent: host });
  return {
    setText: text => view.setState(makeState(text)),
    setTheme: value => { dark = value; view.dispatch({ effects: themeConfig.reconfigure(theme()) }); },
    scrollElement: view.scrollDOM,
    lineTops: lines => {
      const offset = view.documentTop - view.scrollDOM.getBoundingClientRect().top + view.scrollDOM.scrollTop;
      return lines.map(line => view.lineBlockAt(view.state.doc.line(Math.max(1, Math.min(view.state.doc.lines, line + 1))).from).top + offset);
    },
    find: () => { openSearchPanel(view); },
    focus: () => view.focus(), destroy: () => view.destroy()
  };
}
