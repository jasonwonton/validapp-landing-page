// How five answers went: tenths of a second for a right one, null for a wrong one.
// The result, the Story picture and the card in a chat draw these same tiles.
export const CROSS = 'M6 6l12 12M18 6L6 18';
const right = tiles => tiles.filter(tile => tile !== null);
export const seconds = tenths => (tenths / 10).toFixed(1);
/** The five answers, or null when an older server left them out. */
export const tilesOf = tiles => Array.isArray(tiles) && tiles.length === 5 &&
    tiles.every(tile => tile === null || Number.isInteger(tile) && tile >= 0) ? tiles : null;
export const tilesLine = tiles => `${right(tiles).length} of 5` + (right(tiles).length ?
    ` in ${seconds(right(tiles).reduce((sum,tile) => sum + tile,0))} seconds` : '');
export const tilesText = tiles => tiles.map(tile => tile === null ? '⬛' : '🟩').join('');
/** Drawn for the eye alone: the line under the tiles says the same. `mini`: colours only, for a list. */
export const tileRow = (tiles, mini = false) => `<span class="quiz-tiles${mini ? ' mini' : ''}" aria-hidden="true">${tiles.map(tile => tile === null ?
    `<i class="no">${mini ? '' : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round"><path d="${CROSS}"/></svg>`}</i>` :
    `<i${tile > 99 ? ' class="long"' : ''}>${mini ? '' : seconds(tile) + 's'}</i>`).join('')}</span>`;
