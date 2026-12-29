// The name of a target or a cause in the texts of a screen: its title, or its ID when the report gives no usable title.
// The report check (R9.1) does not read titles, so a title can be any JSON value.
export const titleOf = (entry) => (typeof entry?.title === 'string' && entry.title.trim() ? entry.title : entry?.id ?? '');
