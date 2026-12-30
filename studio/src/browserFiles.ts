/** Asks for files. Only works in a click or key press. */
export function pickFiles(accept: string, multiple: boolean, onPick: (files: File[]) => void) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = accept
  input.multiple = multiple
  input.onchange = () => onPick([...(input.files ?? [])])
  input.click()
}

export function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  // The browser may still be reading it for a while.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
