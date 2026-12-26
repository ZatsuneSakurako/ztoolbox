export function slugify(str:string): string {
	return str.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '').toLowerCase()
		.replace(/\W+/g, '-')
		.replace(/(-{2,}|-$)/g, '');
}