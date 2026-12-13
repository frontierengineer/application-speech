// Words said another way than the lexicon or their spelling has it: the names,
// jargon and abbreviations an agent writes most.

// Each word's sounds, as Kokoro writes them in American English; a British
// voice's are made from them. An abbreviation is said as what it is short for.
export const SAID: ReadonlyMap<string, string> = new Map(Object.entries({
  // Formats, and what is in a program or a terminal.
  arg: 'ˈɑɹɡ', async: 'ˈAsˌɪŋk', auth: 'ˈɔθ', btn: 'bˈʌtᵊn', cmd: 'kəmˈænd', config: 'kˈɑnfɪɡ', cron: 'kɹˈɑn', ctl: 'kəntɹˈOl', ctrl: 'kəntɹˈOl', ctx: 'kˈɑntˌɛkst',
  dev: 'dˈɛv', dict: 'dˈɪkt', dir: 'dəɹˈɛktəɹi', enum: 'ˈinʌm', eval: 'ɪvˈæl', fifo: 'fˈIfˌO', func: 'fˈʌŋk', goto: 'ɡˈO tˌu', href: 'ˌAʧ ɹˈɛf', iframe: 'ˈIfɹˌAm', img: 'ˈɪmɪʤ', inline: 'ˈɪnlˌIn', int: 'ˈɪnt', json: 'ʤˈAsən', jsonl: 'ʤˈAsən ˈɛl',
  mkdir: 'mˈAk dəɹˈɛktəɹi', msg: 'mˈɛsɪʤ', monorepo: 'mˈɑnOɹˌipO', oauth: 'ˈO ˌɔθ', param: 'pəɹˈæm', pkg: 'pˈækɪʤ', plugin: 'plˈʌɡˌɪn', py: 'pˈI', readme: 'ɹˈidmˌi', req: 'ɹᵻkwˈɛst', sha: 'ʃˈɑ',
  src: 'sˈɔɹs', stderr: 'stˈændəɹd ˈɛɹəɹ', stdin: 'stˈændəɹd ˈɪn', stdio: 'stˈændəɹd ˌIˈO', stdout: 'stˈændəɹd ˈWt', sudo: 'sˈudˌu', sys: 'sˈɪs', tmp: 'tˈɛmp', todo: 'tˈudˌu', toml: 'tˈɑməl',
  txt: 'tˈɛkst', usr: 'jˈuzəɹ', var: 'vˈɑɹ', vec: 'vˈɛk', wasm: 'wˈɑzəm', wav: 'wˈAv', yaml: 'jˈæməl', yml: 'jˈæməl',
  // Programs, projects and companies.
  chatgpt: 'ʧˈæt ʤˌipˌitˈi', chmod: 'ʧˈAnʤ mˈOd', cmake: 'sˈi mˌAk', cors: 'kˈɔɹz', cuda: 'kˈudə', debian: 'dˈɛbiən', deno: 'dˈinO', emacs: 'ˈimˌæks', esbuild: 'ˌiˈɛs bˌɪld', eslint: 'ˌiˈɛs lˌɪnt', gmail: 'ʤˈimˌAl', gcloud: 'ʤˈi klˌWd', golang: 'ɡˈO lˌæŋ',
  groq: 'ɡɹˈɑk', homebrew: 'hˈOmbɹˌu', ios: 'ˌIˌOˈɛs', kubectl: 'kjˈub kəntɹˈOl', kubernetes: 'kˌubəɹnˈɛɾiz', linkedin: 'lˌɪŋktˈɪn', macos: 'mˈæk ˌOˈɛs', mysql: 'mˈI ˌɛskjˌuˈɛl', nextjs: 'nˈɛkst ʤˌAˈɛs', nginx: 'ˌɛnʤən ˈɛks', nodejs: 'nˈOd ʤˌAˈɛs',
  numpy: 'nˈʌmpˌI', nuxt: 'nˈʌkst', ollama: 'Olˈɑmə', onnx: 'ˈɑnɪks', openai: 'ˈOpᵊn ˌAˈI', paas: 'pˈæs', postgres: 'pˈOstɡɹˌɛs', postgresql: 'pˈOstɡɹˌɛs kjˌuˈɛl', protobuf: 'pɹˈOɾOˌbʌf', pypi: 'pˈI pˌiˈI', pytest: 'pˈI tˌɛst', redis: 'ɹˈɛdɪs', scipy: 'sˈI pˌI',
  sqlite: 'ˌɛskjˌuˈɛl lˌIt', systemd: 'sˌɪstəm dˈi', tauri: 'tˈWɹi', tmux: 'tˈi mˌʌks', vite: 'vˈit', vitest: 'vˈi tˌɛst', vscode: 'vˌiˌɛs kˈOd', vue: 'vjˈu', wifi: 'wˈIfˌI', xcode: 'ˈɛks kˌOd',
  // Names, and other words.
  de: 'də', ian: 'ˈiən', multi: 'mˈʌlti', non: 'nˈɑn', noop: 'nˈO ˌɑp', opcode: 'ˈɑp kˌOd', vs: 'vˈɜɹsəz', whoami: 'hˌu æm ˈI', yagni: 'jˈæɡni',
}));

const listed = (words: string): ReadonlySet<string> => new Set(words.split(' '));

// Said letter by letter, in capitals or not. One with no vowel needs no place
// here, nor does one of up to five capitals that is no word.
export const LETTERED = listed(
  'abi acl acp ai api asr ast avx aws cdn ci cli cpu csv cta dpi eof eol faq fps gpu iam id ide io ip iso jwt llm mcp ocr oom orm os pid poc qa qr rfc roi sdk sla stt svg tui uac udp ui uid uri url usb utc utf uuid ux vad',
);

// Said so only in capitals, as they are, or are taken for, other words in
// small letters.
export const LETTERED_CAPITALS = listed('AC AD CEO CFO CTO DC ETA EU HR LA PO RAG UN US VR');
