import * as fs from "node:fs";
import * as path from "node:path";
import {UserscriptMeta} from "./UserscriptMeta.js";
import type * as ts from "typescript/sync";
import {IUserscriptJson} from "./bo/userscript.js";


export class Userscript {
	readonly #userscriptMeta: UserscriptMeta
	readonly #sourcePath: string
	readonly #fileName: string
	#fileExtension: string
	#fileContent: string|null = null;

	constructor(fileName: string, sourcePath: string) {
		this.#sourcePath = sourcePath;
		this.#fileName = fileName;
		this.#fileExtension = path.extname(fileName).replace(/^\./, '');
		const fileContent = fs.readFileSync(this.filePath, { encoding: 'utf8' });
		this.#userscriptMeta = new UserscriptMeta(fileContent.replace(/\r\n|\r/g, '\n'), fileName);
	}

	static search(sourcePath: string): { userscripts: Userscript[], ignoredFiles: string[] } {
		const files = fs.readdirSync(sourcePath, {
			encoding: 'utf8',
			recursive: true,
			withFileTypes: true
		});

		const output: Userscript[] = [],
			ignoredFiles: string[] = []
		;
		for (let file of files) {
			if (!file.isFile()) continue;

			if (/\.user\.(ts|js|css)$/.test(file.name)) {
				output.push(new this(
					path.join(path.relative(sourcePath, file.parentPath), file.name),
					sourcePath
				));
			} else if (!/\.(d\.ts|map|json)$/.test(file.name)) {
				ignoredFiles.push(file.name);
			}
		}

		return { userscripts: output, ignoredFiles };
	}

	get filePath(): string {
		return path.join(this.#sourcePath, this.#fileName);
	}

	get fileContent(): string {
		if (this.#fileContent) return this.#fileContent;
		return this.#userscriptMeta.fileContent;
	}

	async processContent(projectPath:string): Promise<void> {
		if (this.#fileExtension === 'ts') {

			const tsNamespace = (await import('typescript/sync')),
				ts = new tsNamespace.API(),
				result = ts.transpileModule(this.fileContent, this.#lazyLoadTypescriptOptions(projectPath, tsNamespace))

			this.#fileContent = result.outputText;
			this.#fileExtension = 'js';
		}
	}

	#typescriptOptions: ts.TranspileOptions|null = null;
	#lazyLoadTypescriptOptions(projectPath:string, tsNamespace:typeof ts): ts.TranspileOptions {
		if (!this.#typescriptOptions) {
			const tsOptions: ts.TranspileOptions = this.#typescriptOptions = {};

			const projectTsConfig:ts.TranspileOptions = JSON.parse(fs.readFileSync(path.normalize(`${projectPath}/tsconfig.json`), 'utf8'));

			if ('include' in projectTsConfig) {
				delete projectTsConfig.include;
			}
			if ('exclude' in projectTsConfig) {
				delete projectTsConfig.exclude;
			}
			if (projectTsConfig.compilerOptions) {
				delete projectTsConfig.compilerOptions.rootDir;
				delete projectTsConfig.compilerOptions.types;
				delete projectTsConfig.compilerOptions.resolveJsonModule;
			}

			tsOptions.compilerOptions = projectTsConfig.compilerOptions ?? {};
			tsOptions.compilerOptions.types = [];
			tsOptions.compilerOptions.rootDir = undefined;

			tsOptions.compilerOptions.newLine = tsNamespace.NewLineKind.LF;
			tsOptions.compilerOptions.target = tsNamespace.ScriptTarget.ESNext;
			tsOptions.compilerOptions.module = tsNamespace.ModuleKind.ESNext;
			tsOptions.compilerOptions.moduleResolution = tsNamespace.ModuleResolutionKind.Node16;

			tsOptions.compilerOptions.sourceMap = false;
			tsOptions.compilerOptions.inlineSourceMap = false;
		}
		return this.#typescriptOptions;
	}

	get name(): string {
		const name = this.userscriptMeta.get('name');
		return typeof name === 'string' ? name : this.#fileName;
	}

	get domains(): string[] {
		const domains = this.userscriptMeta.getAll('domain');
		if (domains === false) {
			return [];
		} else if (typeof domains === 'boolean') {
			console.log(domains);
			throw new Error('UNEXPECTED_DOMAIN_VALUE');
		}
		return domains;
	}

	get tags(): string[] {
		const result = this.#userscriptMeta.getAll('tag'),
			output: string[] = Array.isArray(result) ? result : []
		;

		const relativeDirname = path.dirname(this.#fileName);
		if (relativeDirname !== '.') {
			output.push(path.dirname(this.#fileName));
		}
		return output;
	}

	get userscriptMeta(): UserscriptMeta {
		return this.#userscriptMeta;
	}

	toJSON(): IUserscriptJson {
		const grant = this.#userscriptMeta.getAll('grant'),
			match = this.#userscriptMeta.getAll('match'),
			excludeMatches = this.#userscriptMeta.getAll('excludeMatches');

		return {
			name: this.name,
			fileName: this.#fileName,
			ext: this.#fileExtension,
			content: this.fileContent,
			tags: this.tags,
			domains: this.domains,
			match: Array.isArray(match) && match.length ? match : undefined,
			grant: Array.isArray(grant) && grant.length ? grant : undefined,
			excludeMatches: Array.isArray(excludeMatches) && excludeMatches.length ? excludeMatches : undefined,
			meta: this.userscriptMeta.toJSON(),
		}
	}
}
