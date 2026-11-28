declare module '*.css'
/** the loading screen's own files (build.ts), as data: URLs: app.txt <loadscreen> */
declare const __LOADSCREEN__: {
  loadcount: number; background: string; title: [string, string]; sandlot: [string, string]; bar: [string, string]; build: string
}
