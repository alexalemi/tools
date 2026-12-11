// Third-party code for lunapad, bundled into ../lib.js so the app works offline.
export { basicSetup } from 'codemirror';
export { EditorState, Compartment, StateEffect, StateField, Prec } from '@codemirror/state';
export { EditorView, Decoration, WidgetType, keymap } from '@codemirror/view';
export { StreamLanguage, HighlightStyle, syntaxHighlighting } from '@codemirror/language';
export { clojure } from '@codemirror/legacy-modes/mode/clojure';
export { tags } from '@lezer/highlight';
export { vim, Vim, getCM } from '@replit/codemirror-vim';
export { default as MarkdownIt } from 'markdown-it';
export { acceptCompletion } from '@codemirror/autocomplete';
export { indentMore, indentLess } from '@codemirror/commands';
export { default as parinfer } from 'parinfer';
