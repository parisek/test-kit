// Local times for people (R10.25): the ISO time stays in a `title`. An invalid time reads "time unknown".
const dateOf = (iso) => {
	if (typeof iso !== 'string') return null;
	const date = new Date(iso);
	return Number.isNaN(date.getTime()) ? null : date;
};
export const localTime = (iso) => dateOf(iso)?.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) ?? 'time unknown';
// The clock time of the run chip (`Run 09:40`, DESIGN.md "Header").
export const clockTime = (iso) => dateOf(iso)?.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) ?? 'time unknown';
