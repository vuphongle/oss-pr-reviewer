// Offline study only. Keep provider output and validation on the original patch.
export function numberPatch(patch) {
  let oldLine;
  let newLine;
  return patch
    .split('\n')
    .map((line) => {
      const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
      if (header) {
        oldLine = Number(header[1]);
        newLine = Number(header[2]);
        return line;
      }
      if (oldLine === undefined || line.startsWith('\\')) return line;
      if (line.startsWith('+')) return '[new ' + newLine++ + '] ' + line;
      if (line.startsWith('-')) return '[old ' + oldLine++ + '] ' + line;
      if (line.startsWith(' ')) return '[old ' + oldLine++ + ' new ' + newLine++ + '] ' + line;
      oldLine = undefined;
      return line;
    })
    .join('\n');
}
