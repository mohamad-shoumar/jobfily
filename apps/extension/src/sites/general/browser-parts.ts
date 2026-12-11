/** For tests: the parts of a browser that jsdom lacks and filling a form needs. */

class Transfer {
  private readonly held: File[] = [];
  readonly items = { add: (file: File) => this.held.push(file) };
  get files() {
    return this.held as unknown as FileList;
  }
}

export function addBrowserParts(): void {
  Object.assign(globalThis, { DataTransfer: Transfer });
  const held = new WeakMap<HTMLInputElement, FileList>();
  Object.defineProperty(HTMLInputElement.prototype, 'files', {
    configurable: true,
    get(this: HTMLInputElement) {
      return this.type === 'file' ? (held.get(this) ?? []) : null;
    },
    set(this: HTMLInputElement, files: FileList) {
      held.set(this, files);
    },
  });
}
