// The one module that reads the process, so what the plugin depends on
// from outside is in one place.

export function workingDirectory(): string {
  return process.cwd();
}
