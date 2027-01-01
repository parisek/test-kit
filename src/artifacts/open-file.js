// Opens a file for reading without a wait (#727). A FIFO in a report or store that somebody else made blocks a plain
// `open` until a writer comes. With O_NONBLOCK the open returns, and the caller checks the type with `isFile()` on the
// handle before it reads. A regular file reads as before. It follows a symbolic link: a caller that must refuse one
// checks the real path or uses `src/query/plain-file.js`.
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';

/** The whole text of a regular file. Throws for any other type. */
export async function readTextFile(file) {
  const handle = await openForRead(file);
  try {
    if (!(await handle.stat()).isFile()) throw new Error('The path is not a regular file.');
    return await handle.readFile('utf8');
  } finally { await handle.close(); }
}

export const openForRead = (file) => open(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
