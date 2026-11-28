declare module '*.css'
/** the loading screen's own files (build.ts), as data: URLs: app.txt <loadscreen> */
declare const __LOADSCREEN__: {
  loadcount: number; background: string; title: [string, string]; sandlot: [string, string]; bar: [string, string]; build: string
  /** <loadscreen><font>: its bitmap's path, and the bitmap, alphamap and .fm as base64 */
  font: { bitmap: string; png: string; alpha: string; metrics: string }
}
