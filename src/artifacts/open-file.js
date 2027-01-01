// Opens a file for reading without a wait (#727). A FIFO in a report or store that somebody else made blocks a plain
// `open` until a writer comes. With O_NONBLOCK the open returns, and the caller checks the type with `isFile()` on the
// handle before it reads. A regular file reads as before. It follows a symbolic link: a caller that must refuse one
// checks the real path or uses `src/query/plain-file.js`.
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';

export const openForRead = (file) => open(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
