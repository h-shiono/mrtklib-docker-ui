/** The two messages of an output that has nothing to show (DESIGN.md "Empty States"). */
export function emptyOutputText(running: boolean, startLabel = 'Start'): string {
  return running ? 'Waiting for output…' : `No output yet. Press ${startLabel}.`;
}

export const TRACE_OFF_TEXT = 'Trace output is disabled. Set Debug Trace level > 0 in the Output section.';
