import { describe, expect, it } from 'vitest';
import {
  fileNameOf,
  freeName,
  inSourceFolder,
  type LinkDirectoryHandle,
  LinkedFolder,
  type LinkFileHandle,
  missingFolders,
  readFolderTree,
  RESULT_FOLDER,
  SOURCE_FOLDER,
} from './index.js';

/** A folder in memory, with the part of the File System Access API the Ablage uses. Fictional files only. */
type Tree = { [name: string]: Tree | string };

class FakeDir implements LinkDirectoryHandle {
  readonly kind = 'directory' as const;
  permission = 'granted';
  /** When set, creating anything here fails (a folder the browser does not let one write into). */
  readOnly = false;
  /** When set, removing an entry here fails. */
  noRemove = false;
  /** When set, a file written here keeps only half of what was written (a write that broke off). */
  halfWrites = false;
  /** When set, a write here fails on closing. */
  failClose = false;
  /** Whether the files here have the browser's own `move()`, and whether it fails. */
  move: 'ja' | 'nein' | 'scheitert' = 'nein';
  constructor(
    readonly name: string,
    readonly entries: Map<string, FakeDir | FakeFile> = new Map(),
  ) {}
  static of(name: string, tree: Tree): FakeDir {
    const d = new FakeDir(name);
    for (const [k, v] of Object.entries(tree))
      d.entries.set(k, typeof v === 'string' ? new FakeFile(k, v, d) : FakeDir.of(k, v));
    return d;
  }
  /** The files at any depth, by path, as text. */
  files(prefix = ''): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of this.entries) {
      if (v instanceof FakeDir) Object.assign(out, v.files(`${prefix}${k}/`));
      else out[`${prefix}${k}`] = new TextDecoder().decode(v.bytes);
    }
    return out;
  }
  async removeEntry(name: string): Promise<void> {
    if (this.noRemove) throw Object.assign(new Error('not allowed'), { name: 'NotAllowedError' });
    if (!this.entries.delete(name)) throw Object.assign(new Error('not found'), { name: 'NotFoundError' });
  }
  async getDirectoryHandle(name: string, o: { create?: boolean } = {}): Promise<FakeDir> {
    const e = this.entries.get(name);
    if (e instanceof FakeDir) return e;
    if (e || !o.create) throw Object.assign(new Error('not found'), { name: 'NotFoundError' });
    if (this.readOnly) throw Object.assign(new Error('not allowed'), { name: 'NotAllowedError' });
    const d = new FakeDir(name);
    this.entries.set(name, d);
    return d;
  }
  async getFileHandle(name: string, o: { create?: boolean } = {}): Promise<FakeFile> {
    const e = this.entries.get(name);
    if (e instanceof FakeFile) return e;
    if (e || !o.create) throw Object.assign(new Error('not found'), { name: 'NotFoundError' });
    if (this.readOnly) throw Object.assign(new Error('not allowed'), { name: 'NotAllowedError' });
    const f = new FakeFile(name, '', this);
    this.entries.set(name, f);
    return f;
  }
  async *values(): AsyncIterable<FakeDir | FakeFile> {
    yield* [...this.entries.values()];
  }
  async queryPermission(): Promise<string> {
    return this.permission;
  }
  async requestPermission(): Promise<string> {
    return this.permission;
  }
}

class FakeFile implements LinkFileHandle {
  readonly kind = 'file' as const;
  bytes: Uint8Array;
  constructor(
    public name: string,
    text: string,
    public parent: FakeDir,
  ) {
    this.bytes = new TextEncoder().encode(text);
    if (parent.move !== 'nein') this.move = this.moveTo;
  }
  move?: (destination: LinkDirectoryHandle, name: string) => Promise<void>;
  private async moveTo(destination: LinkDirectoryHandle, name: string): Promise<void> {
    if (this.parent.move === 'scheitert') throw Object.assign(new Error('no'), { name: 'NotAllowedError' });
    const to = destination as FakeDir;
    if (to.entries.has(name)) throw Object.assign(new Error('taken'), { name: 'InvalidModificationError' });
    this.parent.entries.delete(this.name);
    to.entries.set(name, this);
    this.parent = to;
    this.name = name;
  }
  async getFile() {
    const bytes = this.bytes;
    return { size: bytes.length, lastModified: 0, arrayBuffer: async () => bytes.slice().buffer };
  }
  async createWritable() {
    let next: Uint8Array = new Uint8Array();
    return {
      write: async (data: Uint8Array | string) => {
        next = typeof data === 'string' ? new TextEncoder().encode(data) : data;
      },
      close: async () => {
        if (this.parent.failClose) throw Object.assign(new Error('disk full'), { name: 'QuotaExceededError' });
        this.bytes = this.parent.halfWrites ? next.slice(0, Math.floor(next.length / 2)) : next;
      },
    };
  }
}

const text = (b: Uint8Array | null) => (b ? new TextDecoder().decode(b) : null);

describe('the tree of the linked folder', () => {
  it('reads every depth, the Wandler’s two folders first, folders before files, by name; hidden entries left out', async () => {
    const root = FakeDir.of('Kita Lerchenbühl', {
      'Notizen.txt': 'x',
      Altbestand: { 'Raumliste_alt.csv': 'a;b' },
      [RESULT_FOLDER]: {},
      [SOURCE_FOLDER]: {
        'Türliste.csv': 'Nr;Breite',
        'Raumliste 10.csv': '',
        'Raumliste 2.csv': '',
      },
      '.versteckt': 'y',
    });
    const tree = await readFolderTree(root);
    expect(tree.name).toBe('Kita Lerchenbühl');
    expect(tree.children.map((n) => n.name)).toEqual([
      SOURCE_FOLDER,
      RESULT_FOLDER,
      'Altbestand',
      'Notizen.txt',
    ]);
    const sources = tree.children[0];
    expect(sources?.kind === 'folder' && sources.children.map((n) => n.path)).toEqual([
      `${SOURCE_FOLDER}/Raumliste 2.csv`,
      `${SOURCE_FOLDER}/Raumliste 10.csv`,
      `${SOURCE_FOLDER}/Türliste.csv`,
    ]);
    expect(tree.files).toBe(5);
    expect(tree.cut).toBe(0);
  });

  it('a huge folder is read up to the limit and counts what it left out', async () => {
    const many: Tree = {};
    for (let i = 1; i <= 12; i++) many[`Datei ${i}.csv`] = '';
    const tree = await readFolderTree(FakeDir.of('Groß', many), 10);
    expect(tree.children).toHaveLength(10);
    expect(tree.cut).toBe(2);
  });

  it('names the Wandler’s folders that are missing', async () => {
    expect(missingFolders(await readFolderTree(FakeDir.of('A', {})))).toEqual([
      SOURCE_FOLDER,
      RESULT_FOLDER,
    ]);
    expect(missingFolders(await readFolderTree(FakeDir.of('A', { [SOURCE_FOLDER]: {} })))).toEqual([
      RESULT_FOLDER,
    ]);
    // A file of that name is no folder.
    expect(
      missingFolders(
        await readFolderTree(FakeDir.of('A', { [SOURCE_FOLDER]: {}, [RESULT_FOLDER]: 'x' })),
      ),
    ).toEqual([RESULT_FOLDER]);
    expect(missingFolders(null)).toEqual([]);
  });

  it('a taken name gets the next free one, without case', () => {
    expect(freeName('LV.xlsx', [])).toBe('LV.xlsx');
    expect(freeName('LV.xlsx', ['lv.XLSX'])).toBe('LV (2).xlsx');
    expect(freeName('LV.xlsx', ['LV.xlsx', 'LV (2).xlsx'])).toBe('LV (3).xlsx');
    expect(freeName('Liesmich', ['Liesmich'])).toBe('Liesmich (2)');
  });
});

describe('linking a folder (a fake handle: the browser’s dialog cannot be driven by a test)', () => {
  it('links, reads the tree and creates nothing', async () => {
    const root = FakeDir.of('Ablage', { 'Raumliste.csv': 'Raum;Fläche' });
    const folder = new LinkedFolder();
    expect(await folder.link(async () => root)).toBe('verknuepft');
    expect(folder.get()).toMatchObject({ status: 'verknuepft', name: 'Ablage', failed: false });
    expect(folder.get().tree?.children.map((n) => n.name)).toEqual(['Raumliste.csv']);
    expect([...root.entries.keys()]).toEqual(['Raumliste.csv']);
    expect(folder.missing()).toEqual([SOURCE_FOLDER, RESULT_FOLDER]);
  });

  it('a cancelled dialog is no failure; a folder the browser does not allow is not linked', async () => {
    const folder = new LinkedFolder();
    expect(
      await folder.link(() =>
        Promise.reject(Object.assign(new Error('x'), { name: 'AbortError' })),
      ),
    ).toBe('abgebrochen');
    const refused = FakeDir.of('Gesperrt', {});
    refused.permission = 'denied';
    expect(await folder.link(async () => refused)).toBe('verweigert');
    expect(folder.get().status).toBe('kein');
  });

  it('creates the missing folders only when asked, and says which', async () => {
    const root = FakeDir.of('Ablage', { [SOURCE_FOLDER]: {} });
    const folder = new LinkedFolder();
    await folder.link(async () => root);
    expect(await folder.createFolders()).toEqual([RESULT_FOLDER]);
    expect(root.entries.get(RESULT_FOLDER)).toBeInstanceOf(FakeDir);
    expect(folder.missing()).toEqual([]);
    expect(await folder.createFolders()).toEqual([]);
  });

  it('reads a file of the folder as bytes', async () => {
    const folder = new LinkedFolder();
    await folder.link(async () =>
      FakeDir.of('Ablage', { [SOURCE_FOLDER]: { 'Türliste.csv': 'Nr;Breite' } }),
    );
    expect(text(await folder.read(`${SOURCE_FOLDER}/Türliste.csv`))).toBe('Nr;Breite');
    expect(await folder.read(`${SOURCE_FOLDER}/fehlt.csv`)).toBeNull();
    expect(await folder.read('../aussen.csv')).toBeNull();
  });

  it('saves into „Umgewandelt“, creating it on the first save, never replacing a file', async () => {
    const root = FakeDir.of('Ablage', {});
    const folder = new LinkedFolder();
    await folder.link(async () => root);
    expect(await folder.saveResult('LV.xlsx', 'eins')).toEqual({
      path: `${RESULT_FOLDER}/LV.xlsx`,
      createdFolder: true,
    });
    expect(await folder.saveResult('LV.xlsx', new TextEncoder().encode('zwei'))).toEqual({
      path: `${RESULT_FOLDER}/LV (2).xlsx`,
      createdFolder: false,
    });
    expect(text(await folder.read(`${RESULT_FOLDER}/LV.xlsx`))).toBe('eins');
    expect(text(await folder.read(`${RESULT_FOLDER}/LV (2).xlsx`))).toBe('zwei');
    // The tree follows the saves.
    expect(folder.missing()).toEqual([SOURCE_FOLDER]);
  });

  it('a folder that refuses writing gives null, and nothing is linked after „lösen“', async () => {
    const root = FakeDir.of('Ablage', {});
    root.readOnly = true;
    const folder = new LinkedFolder();
    await folder.link(async () => root);
    expect(await folder.saveResult('LV.xlsx', 'x')).toBeNull();
    expect(await folder.createFolders()).toBeNull();
    folder.unlink();
    expect(folder.get()).toMatchObject({ status: 'kein', tree: null });
    expect(await folder.saveResult('LV.xlsx', 'x')).toBeNull();
  });
});

describe('a file that becomes the source goes into „Quelldateien“ (13 Dec 2026)', () => {
  const linked = async (root: FakeDir) => {
    const folder = new LinkedFolder();
    await folder.link(async () => root);
    return folder;
  };

  it('knows which paths are in „Quelldateien“, and a path’s file name', () => {
    expect(inSourceFolder(`${SOURCE_FOLDER}/Raumliste.csv`)).toBe(true);
    expect(inSourceFolder(`${SOURCE_FOLDER}/alt/Raumliste.csv`)).toBe(true);
    expect(inSourceFolder('Raumliste.csv')).toBe(false);
    expect(inSourceFolder(`${SOURCE_FOLDER}x/Raumliste.csv`)).toBe(false);
    expect(inSourceFolder(`${RESULT_FOLDER}/LV.xlsx`)).toBe(false);
    expect(fileNameOf('Altbestand/Raumliste.csv')).toBe('Raumliste.csv');
    expect(fileNameOf('Raumliste.csv')).toBe('Raumliste.csv');
  });

  it('copies, checks and then removes the original where the browser has no move(); creates „Quelldateien“ and says so', async () => {
    const root = FakeDir.of('Ablage', { Altbestand: { 'Raumliste.csv': 'Raum;Fläche' } });
    const folder = await linked(root);
    expect(await folder.moveToSources('Altbestand/Raumliste.csv')).toEqual({
      outcome: 'verschoben',
      path: `${SOURCE_FOLDER}/Raumliste.csv`,
      createdFolder: true,
    });
    expect(root.files()).toEqual({ [`${SOURCE_FOLDER}/Raumliste.csv`]: 'Raum;Fläche' });
    // the tree was read again
    expect(folder.missing()).toEqual([RESULT_FOLDER]);
  });

  it('uses the browser’s own move() where it has it', async () => {
    const root = new FakeDir('Ablage');
    root.move = 'ja';
    root.entries.set('Raumliste.csv', new FakeFile('Raumliste.csv', 'Raum', root));
    const folder = await linked(root);
    const file = root.entries.get('Raumliste.csv');
    expect(await folder.moveToSources('Raumliste.csv')).toMatchObject({ outcome: 'verschoben' });
    // the same handle, moved, not a copy
    expect((root.entries.get(SOURCE_FOLDER) as FakeDir).entries.get('Raumliste.csv')).toBe(file);
    expect(root.files()).toEqual({ [`${SOURCE_FOLDER}/Raumliste.csv`]: 'Raum' });
  });

  it('a name taken in „Quelldateien“ never replaces a file: the moved one gets „(2)“', async () => {
    for (const move of ['nein', 'ja'] as const) {
      const root = new FakeDir('Ablage');
      root.move = move;
      root.entries.set('Raumliste.csv', new FakeFile('Raumliste.csv', 'neu', root));
      const sources = new FakeDir(SOURCE_FOLDER);
      sources.entries.set('raumliste.CSV', new FakeFile('raumliste.CSV', 'alt', sources));
      root.entries.set(SOURCE_FOLDER, sources);
      const folder = await linked(root);
      expect(await folder.moveToSources('Raumliste.csv')).toEqual({
        outcome: 'verschoben',
        path: `${SOURCE_FOLDER}/Raumliste (2).csv`,
        createdFolder: false,
      });
      expect(root.files()).toEqual({
        [`${SOURCE_FOLDER}/raumliste.CSV`]: 'alt',
        [`${SOURCE_FOLDER}/Raumliste (2).csv`]: 'neu',
      });
    }
  });

  it('a file already in „Quelldateien“ is not moved', async () => {
    const root = FakeDir.of('Ablage', { [SOURCE_FOLDER]: { alt: { 'Türliste.csv': 'Nr' } } });
    const folder = await linked(root);
    expect(await folder.moveToSources(`${SOURCE_FOLDER}/alt/Türliste.csv`)).toEqual({
      outcome: 'schon-da',
      path: `${SOURCE_FOLDER}/alt/Türliste.csv`,
      createdFolder: false,
    });
    expect(root.files()).toEqual({ [`${SOURCE_FOLDER}/alt/Türliste.csv`]: 'Nr' });
  });

  it('when move() refuses, the copy takes over; the file is never lost', async () => {
    const root = new FakeDir('Ablage');
    root.move = 'scheitert';
    root.entries.set('Raumliste.csv', new FakeFile('Raumliste.csv', 'Raum', root));
    const folder = await linked(root);
    expect(await folder.moveToSources('Raumliste.csv')).toMatchObject({ outcome: 'verschoben' });
    expect(root.files()).toEqual({ [`${SOURCE_FOLDER}/Raumliste.csv`]: 'Raum' });
  });

  describe('a move that fails leaves the file where it was, and no copy behind', () => {
    const fails = async (setUp: (root: FakeDir) => void) => {
      const root = FakeDir.of('Ablage', { [SOURCE_FOLDER]: {}, Altbestand: { 'Raumliste.csv': 'Raum;Fläche' } });
      setUp(root);
      const folder = await linked(root);
      expect(await folder.moveToSources('Altbestand/Raumliste.csv')).toEqual({
        outcome: 'fehlgeschlagen',
        path: 'Altbestand/Raumliste.csv',
        createdFolder: false,
      });
      expect(root.files()).toEqual({ 'Altbestand/Raumliste.csv': 'Raum;Fläche' });
    };
    it('„Quelldateien“ cannot be written into', () =>
      fails((root) => {
        (root.entries.get(SOURCE_FOLDER) as FakeDir).readOnly = true;
      }));
    it('the write fails on closing', () =>
      fails((root) => {
        (root.entries.get(SOURCE_FOLDER) as FakeDir).failClose = true;
      }));
    it('the copy is not complete', () =>
      fails((root) => {
        (root.entries.get(SOURCE_FOLDER) as FakeDir).halfWrites = true;
      }));
    it('the original cannot be removed', () =>
      fails((root) => {
        (root.entries.get('Altbestand') as FakeDir).noRemove = true;
      }));
    it('the original’s folder has no removeEntry', () =>
      fails((root) => {
        Object.defineProperty(root.entries.get('Altbestand') as FakeDir, 'removeEntry', { value: undefined });
      }));
    it('both move() and the copy fail', () =>
      fails((root) => {
        const alt = root.entries.get('Altbestand') as FakeDir;
        alt.move = 'scheitert';
        const f = alt.entries.get('Raumliste.csv') as FakeFile;
        alt.entries.set('Raumliste.csv', new FakeFile(f.name, 'Raum;Fläche', alt));
        (root.entries.get(SOURCE_FOLDER) as FakeDir).failClose = true;
      }));
  });

  it('a file that is not there, or no folder linked, is a failure that changes nothing', async () => {
    const root = FakeDir.of('Ablage', { 'Raumliste.csv': 'x' });
    const folder = await linked(root);
    expect(await folder.moveToSources('fehlt.csv')).toMatchObject({ outcome: 'fehlgeschlagen' });
    expect(await folder.moveToSources('../aussen.csv')).toMatchObject({ outcome: 'fehlgeschlagen' });
    expect(root.files()).toEqual({ 'Raumliste.csv': 'x' });
    folder.unlink();
    expect(await folder.moveToSources('Raumliste.csv')).toMatchObject({ outcome: 'fehlgeschlagen' });
    expect(root.files()).toEqual({ 'Raumliste.csv': 'x' });
  });

  it('copies a file chosen from outside into „Quelldateien“; the same file again is not copied twice', async () => {
    const root = FakeDir.of('Ablage', {});
    const folder = await linked(root);
    const bytes = new TextEncoder().encode('Nr;Breite');
    expect(await folder.copyToSources('Türliste.csv', bytes)).toEqual({
      outcome: 'kopiert',
      path: `${SOURCE_FOLDER}/Türliste.csv`,
      createdFolder: true,
    });
    expect(await folder.copyToSources('Türliste.csv', bytes)).toEqual({
      outcome: 'schon-da',
      path: `${SOURCE_FOLDER}/Türliste.csv`,
      createdFolder: false,
    });
    // another file of that name gets „(2)“
    expect(await folder.copyToSources('Türliste.csv', new TextEncoder().encode('Nr;Höhe'))).toEqual({
      outcome: 'kopiert',
      path: `${SOURCE_FOLDER}/Türliste (2).csv`,
      createdFolder: false,
    });
    expect(root.files()).toEqual({
      [`${SOURCE_FOLDER}/Türliste.csv`]: 'Nr;Breite',
      [`${SOURCE_FOLDER}/Türliste (2).csv`]: 'Nr;Höhe',
    });
    expect(folder.get().tree?.files).toBe(2);
  });

  it('a copy that fails leaves nothing behind; without a linked folder nothing is copied', async () => {
    const root = FakeDir.of('Ablage', { [SOURCE_FOLDER]: {} });
    (root.entries.get(SOURCE_FOLDER) as FakeDir).halfWrites = true;
    const folder = await linked(root);
    expect(await folder.copyToSources('Türliste.csv', new TextEncoder().encode('Nr;Breite'))).toEqual({
      outcome: 'fehlgeschlagen',
      path: null,
      createdFolder: false,
    });
    expect(root.files()).toEqual({});
    expect(await new LinkedFolder().copyToSources('Türliste.csv', new Uint8Array([1]))).toBeNull();
  });
});
