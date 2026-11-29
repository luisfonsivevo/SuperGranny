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
}

export abstract class System {
  readonly code: string
  readonly deps: string[]
  chunks: Chunk[] = []
  constructor(code: string, deps: string[] = []) {
    this.code = code
    this.deps = deps
  }
  /** vtable +0x14: a new chunk of this system */
  abstract make(): Chunk
  add(c: Chunk) {
    this.chunks.push(c)
  }
  remove(c: Chunk) {
    const i = this.chunks.indexOf(c)
    if (i >= 0) this.chunks.splice(i, 1)
  }
  update(_dt: number) {}
  draw() {}
}

export class GameObject {
  name = '' // +0x18: its template's name
  id = '' // +0x34: (Name X)
  man!: ObjectsManager
  chunks = new Map<string, Chunk[]>()
  dead = false
  /** vtable +0x7c: its (Data ...) list, or null when it has none */
  loadData(_l: SList | null) {}
  /** 0x4628e0: its chunk of system `sys` with id `id` ('' the first) */
  chunk<T extends Chunk>(sys: string, id = ''): T | undefined {
    const l = this.chunks.get(sys)
    if (!l?.length) return undefined
    return (id === '' ? l[0] : l.find(c => c.id === id)) as T | undefined
  }
  /** a message (MessageReceiver) */
  message(_msg: string, _from?: GameObject) {}
  update(_dt: number) {}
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
          c = s.make()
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

  /** an object made by name, its own entries applied, added to the world */
  spawn(l: SList): GameObject {
    const o = this.create(String(l[0]))
    this.apply(o, l, true)
    this.resolve(o)
    this.objects.push(o)
    return o
  }

  /** 0x468830: an objects file's (Objects ...) */
  load(file: string): GameObject[] {
    const root = parse(file)
    const out: GameObject[] = []
    for (let i = 1; i < root.length; i++) {
      const sec = root[i]
      if (!Array.isArray(sec) || sec[0] !== 'Objects') continue
      for (let k = 1; k < sec.length; k++) {
        const o = sec[k]
        if (Array.isArray(o) && typeof o[0] === 'string') out.push(this.spawn(o))
      }
    }
    return out
  }

  /** removes an object and its chunks */
  kill(o: GameObject) {
    o.dead = true
    for (const list of o.chunks.values()) for (const c of list) c.sys.remove(c)
    const i = this.objects.indexOf(o)
    if (i >= 0) this.objects.splice(i, 1)
  }
}
