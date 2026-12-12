/* The object system (ObjectsManager and its kin): entities made of components ("chunks"), each chunk belonging to a
   system that updates or draws all of its chunks.
   - Templates (0x4691d0): a file's top-level sections (Base, Final, ...) hold (Name Parent? chunks...) entries; a
     Final one may be created. Objects files (0x468830): (Objects (Name chunks...)...), each made by name.
   - Making one (0x467bb0): its template's parent chain leads to a class the game registers (OCreator); that class is
     made and the template applied (0x464d60).
   - Applying a definition (0x464540): a template's parent first, then its own entries in order. (Data ...) goes to the
     object (LoadData, vtable +0x7c); (Name X) sets its 4-letter id; (Label ...) is the editor's; any other list is a
     chunk of the system named by its first four letters (POSI, SPRT, TEXT, ...), with an optional id word after the
     name (SPRT "   1"), made on first mention and initialized from the list each time (chunk->Init). An object of a
     level or menu file applies its own entries the same way, with no parent; one with no Data still gets LoadData().
   - After that each chunk is handed the chunks of the systems its system depends on (0x4629e0: "Unresolved
     dependencies in systems" when one is missing). */
import { parse, head, type SList, type SNode } from '../sexp.ts'

/** a chunk or object id: the first four characters of a word (the game packs them into an int) */
export const code4 = (s: string) => s.slice(0, 4)

export abstract class Chunk {
  obj!: GameObject
  sys!: System
  id = '' // +0x1c: '' for the first (unnamed) chunk of a system
  /** chunk->Init: its list, from the entry after the name */
  init(_l: SList) {}
  /** vtable 0: a chunk of a system this one depends on */
  depend(_c: Chunk) {}
  /** the system's per-frame update of this chunk */
  update(_dt: number) {}
  /** its destructor, as its object is deleted */
  destroyed() {}
}

export abstract class System {
  readonly code: string
  readonly deps: string[]
  chunks: Chunk[] = []
  man!: ObjectsManager
  constructor(code: string, deps: string[] = []) {
    this.code = code
    this.deps = deps
  }
  /** vtable +0x14: a new chunk of this system (`id`: the id word it is named with) */
  abstract make(id: string): Chunk
  add(c: Chunk) {
    if (!this.chunks.includes(c)) this.chunks.push(c)
  }
  remove(c: Chunk) {
    const i = this.chunks.indexOf(c)
    if (i >= 0) this.chunks.splice(i, 1)
  }
  update(_dt: number): void | Promise<void> {}
  /** +8: before the frame */
  preDraw() {}
  /** +0x10: the frame */
  draw() {}
  /** +0xc: after the frame */
  postDraw() {}
  /** its after-the-frame drawing draws anything (for the page: a canvas only for a drawing) */
  drawsAfter() {
    return false
  }
  /** +0x1c: an object joined the world */
  objectAdded(_o: GameObject) {}
  /** an object leaves its manager */
  objectRemoved(_o: GameObject) {}
}

export class GameObject {
  /** its destructor's own work when its manager removes it (0x4653b0 deletes it): its sounds stopped */
  destroyed() {}
  /** its C++ class's name (0x462c10, set by its constructor through 0x462220) */
  readonly cls: string = 'Object'
  name = '' // +0x18: its template's name
  creator = '' // its OCreator's (class's) name (0x462c10)
  id = '' // +0x34: (Name X)
  man!: ObjectsManager
  chunks = new Map<string, Chunk[]>()
  dead = false // +4: removed at the end of the update (0x4657a0)
  drawFirst = false // +0x3d: drawn before the systems draw
  /** on the page (scene.ts): it draws something of its own before the frame, in the frame; it is a button or slider,
      an element over its collision box */
  drawsPre = false
  drawsOwn = false
  hitBox = false
  /** vtable +0x7c: its (Data ...) list, or null when it has none */
  loadData(_l: SList | null) {}
  /** 0x4628e0: its chunk of system `sys` with id `id` ('' the first) */
  chunk<T extends Chunk>(sys: string, id = ''): T | undefined {
    const l = this.chunks.get(sys)
    if (!l?.length) return undefined
    return (id === '' ? l[0] : l.find(c => c.id === id)) as T | undefined
  }
  /** a message (MessageReceiver, vtable 0) */
  message(_code: string, _param: unknown, _from?: unknown): void | Promise<void> {}
  /** vtable +0xc: its collision chunk `mine` met `other`'s chunk `theirs` (v: their position less its own) */
  collide(_other: GameObject, _v: { x: number; y: number }, _theirs: Chunk, _mine: Chunk) {}
  /** vtable +0x10: another's colliding chunk met its chunk */
  collidedBy(_other: GameObject, _v: { x: number; y: number }, _theirs: Chunk, _mine: Chunk) {}
  /** vtable +0x84: false when it is done (then removed); a promise when it runs a modal screen */
  update(_dt: number): boolean | Promise<boolean> {
    return true
  }
  /** vtable +0x88: before the frame, after the systems */
  preDraw() {}
  /** vtable +0x8c: the frame (before the systems when drawFirst, else after them) */
  draw() {}
}

type Def = { node: SList; parent: string; final: boolean }
type Ctor = new () => GameObject

export class ObjectsManager {
  defs = new Map<string, Def>() // +0x88
  classes = new Map<string, Ctor>() // DAT_0053a270, the OCreators
  systems = new Map<string, System>() // +0xb4
  objects: GameObject[] = []

  register(name: string, c: Ctor) {
    this.classes.set(name, c)
  }
  addSystem(s: System) {
    s.man = this
    this.systems.set(s.code, s)
  }

  /** 0x4691d0: a template file */
  loadDefs(file: string) {
    const root = parse(file)
    for (let i = 1; i < root.length; i++) {
      const sec = root[i]
      if (!Array.isArray(sec) || !sec.length) continue
      const final = sec[0] === 'Final'
      for (let k = 1; k < sec.length; k++) {
        const d = sec[k]
        if (!Array.isArray(d) || typeof d[0] !== 'string') continue
        const parent = typeof d[1] === 'string' ? d[1] : ''
        this.defs.set(d[0], { node: d, parent, final })
      }
    }
  }

  /** 0x467a30: the class a template name makes ('' for none) */
  className(name: string) {
    let n = name
    while (!this.classes.has(n)) {
      const d = this.defs.get(n)
      if (!d || !d.parent) return ''
      n = d.parent
    }
    return n
  }
  /** 0x467bb0 */
  create(name: string): GameObject {
    let n = name
    while (!this.classes.has(n)) {
      const d = this.defs.get(n)
      if (!d || !d.parent) throw new Error(`Object ${name} not found!`)
      n = d.parent
    }
    const d = this.defs.get(name)
    const o = new (this.classes.get(n)!)()
    o.man = this
    o.creator = n
    o.name = name
    if (d) this.apply(o, d.node, false)
    return o
  }

  /** 0x464540: the entries of `l` after its name; `own` for an object's own list (its words are no parent) */
  apply(o: GameObject, l: SList, own: boolean) {
    let data = false
    for (let i = 1; i < l.length; i++) {
      const e: SNode = l[i]
      if (!Array.isArray(e)) {
        if (typeof e === 'string' && !own) {
          const d = this.defs.get(e)
          if (d) this.apply(o, d.node, false)
        }
        continue
      }
      if (!e.length) continue
      const name = head(e)
      if (name.slice(0, 4) === 'Data' && name.length === 4) {
        data = true
        o.loadData(e)
      } else if (name === 'Name') {
        o.id = code4(typeof e[1] === 'string' ? e[1] : '')
      } else if (name !== 'Label') {
        const sys = code4(name)
        const id = typeof e[1] === 'string' ? code4(e[1]) : ''
        // the first chunk of that system when no id is given, whatever its own id (0x4628e0)
        let c = o.chunk(sys, id)
        if (!c) {
          const s = this.systems.get(sys)
          if (!s) throw new Error('Unknown system: ' + name)
          c = s.make(id)
          c.id = id
          c.sys = s
          c.obj = o
          const list = o.chunks.get(sys) ?? []
          list.push(c)
          o.chunks.set(sys, list)
        }
        c.init(e)
      }
    }
    if (!data && own) o.loadData(null)
  }

  /** 0x463d00: template `name`'s (and its parents') entries for the chunk of system `sys` (id `id`) of `o` again */
  applyOnly(o: GameObject, name: string, sys: string, id: string) {
    const d = this.defs.get(name)
    if (!d) return
    const l = d.node
    for (let i = 1; i < l.length; i++) {
      const e: SNode = l[i]
      if (!Array.isArray(e)) {
        if (typeof e === 'string' && this.defs.has(e)) this.applyOnly(o, e, sys, id)
        continue
      }
      if (!e.length) continue
      const n = head(e)
      if (n.slice(0, 4) === 'Data' || n === 'Name' || n === 'Label') continue
      if (code4(n) !== sys) continue
      const cid = typeof e[1] === 'string' ? code4(e[1]) : ''
      if (cid !== id) continue
      o.chunk(sys, id)?.init(e)
    }
  }
  /** 0x463b80: a new chunk of system `sys` (id `id`) on `o`, in the system (its dependencies by resolve) */
  addChunk<T extends Chunk>(o: GameObject, sys: string, id: string): T {
    const s = this.systems.get(sys)!
    const c = s.make(id)
    c.id = id
    c.sys = s
    c.obj = o
    const list = o.chunks.get(sys) ?? []
    list.push(c)
    o.chunks.set(sys, list)
    s.add(c)
    return c as T
  }
  /** 0x463bb0: its chunk of system `sys` with id `id` taken off it and out of the system */
  removeChunk(o: GameObject, sys: string, id: string) {
    const list = o.chunks.get(sys)
    const c = o.chunk(sys, id)
    if (!list || !c) return
    list.splice(list.indexOf(c), 1)
    c.sys.remove(c)
  }
  /** 0x4629e0: each chunk gets the chunks it depends on; then the systems take the object's chunks */
  resolve(o: GameObject) {
    for (const list of o.chunks.values())
      for (const c of list)
        for (const dep of c.sys.deps) {
          const d = o.chunk(dep)
          if (!d) throw new Error('Unresolved dependencies in systems')
          c.depend(d)
        }
    for (const list of o.chunks.values()) for (const c of list) c.sys.add(c)
  }

  /* ---- the world (0x465640 update, 0x4657a0 removal, 0x465410/0x4654f0/0x4654a0 drawing) ---- */
  /** vtable +8 (0x4675d0 and the managers' own): an object joins the world */
  add(o: GameObject) {
    this.objects.push(o)
    for (const s of this.systems.values()) s.objectAdded(o)
  }
  /** vtable +0x14: a (Meta (key value)...) entry of an objects file */
  async meta(_k: string, _v: string) {}
  /** vtable 0: an objects file has been read */
  loaded() {}

  /** 0x468830: an objects file's objects, each made by name, its own entries applied, added and updated once (with
      no time); `clear` first removes all there are (vtable +0x18). 0x468030 (`only`): just the objects of those
      classes, nothing removed first */
  async load(file: string, clear: boolean, only?: Set<string>): Promise<GameObject[]> {
    if (clear) this.clear()
    const root = parse(file)
    const out: GameObject[] = []
    for (let i = 1; i < root.length; i++) {
      const sec = root[i]
      if (!Array.isArray(sec)) continue
      if (sec[0] === 'Meta') {
        for (let k = 1; k < sec.length; k++) {
          const m = sec[k]
          if (Array.isArray(m) && typeof m[0] === 'string') await this.meta(m[0], typeof m[1] === 'string' ? m[1] : '')
        }
      } else if (sec[0] === 'Objects')
        for (let k = 1; k < sec.length; k++) {
          const l = sec[k]
          if (!Array.isArray(l) || typeof l[0] !== 'string') continue
          if (only && !only.has(this.className(l[0]))) continue
          let o: GameObject
          try {
            o = this.create(l[0])
          } catch (e) {
            throw new Error('Unknown object: ' + l[0], { cause: e })
          }
          this.apply(o, l, true)
          o.name = l[0]
          this.resolve(o)
          this.add(o)
          await this.ready(o)
          o.update(0)
          out.push(o)
        }
    }
    this.file = file
    this.loaded()
    return out
  }
  file = '' // +0xd8
  /** the object's files (animations and their images) loaded: the game reads them as it makes the object */
  async ready(o: GameObject) {
    const own = (o as { pending?: Promise<unknown>[] }).pending
    if (own?.length) await Promise.all(own.splice(0))
    for (const list of o.chunks.values())
      for (const c of list) {
        const p = (c as { pending?: Promise<unknown>[] }).pending
        if (p?.length) await Promise.all(p.splice(0))
      }
  }

  /** 0x465640 */
  async update(dt: number) {
    for (const s of this.systems.values()) {
      await s.update(dt)
      await this.flush()
    }
    for (let i = 0; i < this.objects.length; i++) {
      const o = this.objects[i]
      let r = o.update(dt)
      if (typeof r !== 'boolean') r = await r
      if (!r) o.dead = true
      await this.flush()
    }
  }
  /** what a collision (called as it is found, and not waited for) runs then, as a modal screen: here run once the
      system that found it is done */
  waits: (() => Promise<void>)[] = []
  async flush() {
    while (this.waits.length) await this.waits.shift()!()
  }
  /** 0x4657a0: the objects marked dead removed */
  sweep() {
    for (const o of [...this.objects]) if (o.dead) this.remove(o)
  }
  /** vtable +0xc (0x4653b0): removes an object and its chunks, and deletes it (its vtable +0x78: destroyed) */
  remove(o: GameObject) {
    for (const s of this.systems.values()) s.objectRemoved(o)
    for (const list of o.chunks.values()) for (const c of list) c.sys.remove(c)
    const i = this.objects.indexOf(o)
    if (i >= 0) this.objects.splice(i, 1)
    o.destroyed()
    for (const list of o.chunks.values()) for (const c of list) c.destroyed()
  }
  /** 0x465940: every object removed */
  clear() {
    for (const o of [...this.objects]) this.remove(o)
  }
  /** 0x465410 */
  preDraw() {
    for (const s of this.systems.values()) s.preDraw()
    for (const o of this.objects) o.preDraw()
  }
  /** 0x4654f0 */
  draw() {
    for (const o of this.objects) if (o.drawFirst) o.draw()
    for (const s of this.systems.values()) s.draw()
    for (const o of this.objects) if (!o.drawFirst) o.draw()
  }
  /** 0x4654a0 */
  postDraw() {
    for (const s of this.systems.values()) s.postDraw()
  }
  /** any of its systems' after-the-frame drawing draws anything */
  drawsAfter() {
    for (const s of this.systems.values()) if (s.drawsAfter()) return true
    return false
  }
  /** an object by its (Name X) id: 0x4675d0 sets the map's entry for it (+0xf4) as each joins, so the last that joined */
  byId(id: string) {
    for (let i = this.objects.length - 1; i >= 0; i--) if (this.objects[i].id === id) return this.objects[i]
    return undefined
  }
  /** a system by its code */
  system<T extends System>(code: string) {
    return this.systems.get(code) as T | undefined
  }
}
