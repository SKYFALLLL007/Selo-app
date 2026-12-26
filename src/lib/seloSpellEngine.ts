// Motor Avançado de Correção, Autocompletar e Sugestões PT-BR do SeloChat
// 100% Offline, em memória RAM efêmera, sem envio de rede e sem histórico em disco.
// Apenas sugere palavras para o usuário tocar se quiser — nunca interfere no texto digitado.

import { PT_BR_FREQ_WORDS_RAW } from './seloPtBrDict';

export interface SpellSuggestion {
  word: string;
  source: 'exact' | 'accent' | 'abbrev' | 'typo' | 'prefix';
  score: number;
}

export interface SpellCheckResult {
  rawWord: string;
  normalizedWord: string;
  hasError: boolean;
  isValid: boolean;
  isPrefix: boolean;
  primarySuggestion: string;
  suggestions: string[];
  startIndex: number;
  endIndex: number;
}

const QWERTY_NEIGHBORS: Record<string, string> = {
  a: 'qwsz',
  b: 'vghn',
  c: 'xdfv',
  d: 'serfcx',
  e: 'wsdr',
  f: 'drtgvc',
  g: 'ftyhbv',
  h: 'gyujnb',
  i: 'ujko',
  j: 'huikmn',
  k: 'jiolm',
  l: 'kopç',
  m: 'njk',
  n: 'bhjm',
  o: 'iklp',
  p: 'olç',
  q: 'wa',
  r: 'edft',
  s: 'awedxz',
  t: 'rfgy',
  u: 'yhji',
  v: 'cfgb',
  w: 'qase',
  x: 'zsdc',
  y: 'tghu',
  z: 'asx',
  ç: 'lp',
};

// Abreviações comuns de conversa -> alternativas reais e limpas
const CHAT_ABBREVIATIONS: Record<string, string[]> = {
  vc: ['você', 'vocês'],
  vcs: ['vocês'],
  tbm: ['também'],
  tb: ['também'],
  tamem: ['também'],
  tmb: ['também'],
  pq: ['porque', 'por que', 'porquê'],
  pqq: ['porque', 'por que'],
  oq: ['o que', 'o quê'],
  hj: ['hoje'],
  blz: ['beleza'],
  obg: ['obrigado', 'obrigada'],
  obgd: ['obrigado', 'obrigada'],
  obgda: ['obrigada'],
  obgdo: ['obrigado'],
  td: ['tudo', 'todo'],
  tdo: ['tudo', 'todo'],
  ctz: ['certeza', 'com certeza'],
  msg: ['mensagem', 'mensagens'],
  msgs: ['mensagens', 'mensagem'],
  gnt: ['gente'],
  vlw: ['valeu'],
  flw: ['falou'],
  dps: ['depois'],
  agr: ['agora'],
  cmg: ['comigo'],
  cntg: ['contigo'],
  qto: ['quanto', 'quanta'],
  qta: ['quanta', 'quanto'],
  qtos: ['quantos'],
  qtas: ['quantas'],
  dnd: ['de nada'],
  dnada: ['de nada'],
  tmj: ['tamo junto'],
  fds: ['fim de semana'],
  pfv: ['por favor'],
  pfvr: ['por favor'],
  pf: ['por favor'],
  mn: ['mano', 'mana'],
  mdd: ['meu deus'],
  nss: ['nossa'],
  sdds: ['saudades', 'saudade'],
  sdd: ['saudade', 'saudades'],
  sqn: ['só que não'],
  pdc: ['pode crer'],
  pdp: ['pode pá'],
  qnd: ['quando'],
  qndo: ['quando'],
  qd: ['quando'],
  msm: ['mesmo', 'mesma'],
  msmo: ['mesmo'],
  kd: ['cadê'],
  cade: ['cadê'],
  bjs: ['beijos', 'beijo'],
  bjo: ['beijo', 'beijos'],
  abs: ['abraços', 'abraço'],
  abr: ['abraço', 'abraços'],
  amg: ['amigo', 'amiga'],
  amga: ['amiga'],
  amgs: ['amigos', 'amigas'],
  hrs: ['horas', 'hora'],
  hr: ['hora', 'horas'],
  min: ['minuto', 'minutos'],
  seg: ['segundo', 'segundos'],
  vdd: ['verdade'],
  nda: ['nada'],
  ngm: ['ninguém'],
  algm: ['alguém'],
  tlvz: ['talvez'],
  cgd: ['chegando'],
  falnd: ['falando'],
  fznd: ['fazendo'],
  eqt: ['enquanto'],
  enqt: ['enquanto'],
  att: ['atualização', 'atenciosamente'],
  tel: ['telefone'],
  cel: ['celular'],
  num: ['número'],
  cod: ['código'],
  info: ['informação', 'informações'],
  notif: ['notificação', 'notificações'],
  cfg: ['configuração', 'configurações'],
  obs: ['observação', 'observações'],
  prof: ['professor', 'professora'],
  adm: ['administrador'],
  zap: ['mensagem'],
  tá: ['tá', 'está'],
  ta: ['está', 'tá'],
  to: ['estou', 'tô'],
  tô: ['tô', 'estou'],
  q: ['que'],
  n: ['não'],
};

// Erros ortográficos/fonéticos/digitação diretos e inequívocos (sem incluir homógrafos válidos como "esta"/"nos"/"da"/"pode")
const COMMON_TYPO_FIXES: Record<string, string[]> = {
  voci: ['você'],
  voce: ['você'],
  voces: ['vocês'],
  voçe: ['você'],
  voçê: ['você'],
  vcê: ['você'],
  caza: ['casa'],
  cazas: ['casas'],
  faser: ['fazer'],
  fasendo: ['fazendo'],
  fais: ['faz'],
  obirgado: ['obrigado'],
  obrigadi: ['obrigado'],
  obrigdo: ['obrigado'],
  obrigad: ['obrigado', 'obrigada'],
  obrigdaa: ['obrigada'],
  obrigadaa: ['obrigada'],
  brigada: ['obrigada'],
  brigado: ['obrigado'],
  tambem: ['também'],
  tambe: ['também'],
  tambm: ['também'],
  tabem: ['também'],
  nao: ['não'],
  naoo: ['não'],
  naum: ['não'],
  estao: ['estão'],
  entao: ['então'],
  entaum: ['então'],
  ate: ['até'],
  ja: ['já'],
  so: ['só'],
  la: ['lá'],
  agua: ['água'],
  rapido: ['rápido'],
  rapida: ['rápida'],
  facil: ['fácil'],
  dificil: ['difícil'],
  faciu: ['fácil'],
  dificiu: ['difícil'],
  legau: ['legal'],
  braziu: ['brasil'],
  comessar: ['começar'],
  comecar: ['começar'],
  comessou: ['começou'],
  comecou: ['começou'],
  ancioso: ['ansioso'],
  anciosa: ['ansiosa'],
  anciedade: ['ansiedade'],
  geito: ['jeito'],
  diser: ['dizer'],
  viagen: ['viagem'],
  homen: ['homem'],
  concerteza: ['com certeza'],
  derrepente: ['de repente'],
  agentee: ['a gente'],
  encomodo: ['incômodo'],
  incomodo: ['incômodo'],
  excessao: ['exceção'],
  exceçao: ['exceção'],
  ecessao: ['exceção'],
  paralizar: ['paralisar'],
  mecher: ['mexer'],
  chicara: ['xícara'],
  xicara: ['xícara'],
  enchada: ['enxada'],
  esperiencia: ['experiência'],
  experiencia: ['experiência'],
  espressao: ['expressão'],
  ispero: ['espero'],
  intender: ['entender'],
  intendi: ['entendi'],
  intendeu: ['entendeu'],
  istudar: ['estudar'],
  iscrever: ['escrever'],
  isquecer: ['esquecer'],
  isqueci: ['esqueci'],
  esqueser: ['esquecer'],
  tme: ['tem'],
  qeu: ['que'],
  qeur: ['quer'],
  qero: ['quero'],
  qeuro: ['quero'],
  msagme: ['mensagem'],
  mensagen: ['mensagem'],
  menssagem: ['mensagem'],
  mensagenss: ['mensagens'],
  deposi: ['depois'],
  depoiss: ['depois'],
  depios: ['depois'],
  amgia: ['amiga'],
  amgio: ['amigo'],
  prossesso: ['processo'],
  sucesso: ['sucesso'],
  suceso: ['sucesso'],
  acesso: ['acesso'],
  aceso: ['acesso', 'aceso'],
  situaçao: ['situação'],
  situacao: ['situação'],
  coraçao: ['coração'],
  coracao: ['coração'],
  comunicaçao: ['comunicação'],
  comunicacao: ['comunicação'],
  informaçao: ['informação'],
  informacao: ['informação'],
  opçao: ['opção'],
  opcao: ['opção'],
  reuniao: ['reunião'],
  reunião: ['reunião'],
  decisao: ['decisão'],
  decizao: ['decisão'],
  atencao: ['atenção'],
  atençao: ['atenção'],
  direcao: ['direção'],
  direçao: ['direção'],
  solucao: ['solução'],
  soluçao: ['solução'],
  funcao: ['função'],
  funçao: ['função'],
  notificacao: ['notificação'],
  notificaçao: ['notificação'],
  notificacoes: ['notificações'],
  configuracao: ['configuração'],
  configuraçao: ['configuração'],
  configuracoes: ['configurações'],
  verificacao: ['verificação'],
  verificaçao: ['verificação'],
  correcao: ['correção'],
  correçao: ['correção'],
  sugestao: ['sugestão'],
  sugestoes: ['sugestões'],
  seguranca: ['segurança'],
  ligacao: ['ligação'],
  ligacão: ['ligação'],
  atualizacao: ['atualização'],
  atualizaçao: ['atualização'],
  conexao: ['conexão'],
  versao: ['versão'],
  razão: ['razão'],
  razao: ['razão'],
  questao: ['questão'],
  relacao: ['relação'],
  relaçao: ['relação'],
  operacao: ['operação'],
  musica: ['música'],
  historia: ['história'],
  familia: ['família'],
  politica: ['política'],
  relogio: ['relógio'],
  cafe: ['café'],
  alcool: ['álcool'],
  gratis: ['grátis'],
  alguem: ['alguém'],
  ninguem: ['ninguém'],
  tambemm: ['também'],
  porq: ['porque', 'por que'],
  porqu: ['porque'],
  porqeu: ['porque'],
  trabalh: ['trabalho'],
  trabaho: ['trabalho'],
  trabalando: ['trabalhando'],
  chegano: ['chegando'],
  falano: ['falando'],
  fazeno: ['fazendo'],
  quereno: ['querendo'],
  sabeno: ['sabendo'],
  comeno: ['comendo'],
  dormino: ['dormindo'],
  esperano: ['esperando'],
  mandano: ['mandando'],
  precisano: ['precisando'],
  tentano: ['tentando'],
  olhano: ['olhando'],
  escutei: ['escutei'],
  falara: ['falar'],
  falaar: ['falar'],
  ajduar: ['ajudar'],
  ajdua: ['ajuda'],
  certezaa: ['certeza'],
  poblema: ['problema'],
  pobrema: ['problema'],
  probrema: ['problema'],
  probelma: ['problema'],
  menas: ['menos'],
  seje: ['seja'],
  esteje: ['esteja'],
  traze: ['traz', 'trazer'],
  fize: ['fiz', 'fizer'],
  quisse: ['quisesse'],
  tivese: ['tivesse'],
  podiaa: ['podia'],
  nois: ['nós'],
  amanha: ['amanhã'],
  sabado: ['sábado'],
  terca: ['terça'],
  proximo: ['próximo'],
  proxima: ['próxima'],
  ultimo: ['último'],
  ultima: ['última'],
  otimo: ['ótimo'],
  otima: ['ótima'],
  pessimo: ['péssimo'],
  pessima: ['péssima'],
  numero: ['número'],
  codigo: ['código'],
  audio: ['áudio'],
  video: ['vídeo'],
  telefon: ['telefone'],
  telefne: ['telefone'],
  celula: ['celular'],
  celulra: ['celular'],
  enderec: ['endereço'],
  endereco: ['endereço'],
  teclad: ['teclado'],
  tecldo: ['teclado'],
  convers: ['conversa'],
  amig: ['amigo', 'amiga'],
  mto: ['muito'],
  mt: ['muito'],
  muito: ['muito'],
  muinto: ['muito'],
  muitoo: ['muito'],
  agoora: ['agora'],
  agoraa: ['agora'],
  tardee: ['tarde'],
  noitee: ['noite'],
  perfeiito: ['perfeito'],
  perfiito: ['perfeito'],
  funcionano: ['funcionando'],
  funcionaodo: ['funcionando'],
  funconando: ['funcionando'],
  desveicular: ['desvincular'],
  desveiculou: ['desvinculou'],
  desveiculado: ['desvinculado'],
  inguinorada: ['ignorada'],
  inguinorado: ['ignorado'],
  ingnorar: ['ignorar'],
  ingnorado: ['ignorado'],
  ingnorada: ['ignorada'],
  vorreto: ['correto'],
  corretament: ['corretamente'],
  exelente: ['excelente'],
  excellente: ['excelente'],
  neccessario: ['necessário'],
  necesario: ['necessário'],
  necessario: ['necessário'],
  necessaria: ['necessária'],
  possivel: ['possível'],
  impossivel: ['impossível'],
  disponivel: ['disponível'],
  incluido: ['incluído'],
  privilégio: ['privilégio'],
  privilegio: ['privilégio'],
  prejuizo: ['prejuízo'],
  beneficio: ['benefício'],
  dificuldade: ['dificuldade'],
  deficuldade: ['dificuldade'],
  deficil: ['difícil'],
  depois: ['depois'],
  depis: ['depois'],
  escola: ['escola'],
  iscola: ['escola'],
  escreve: ['escreve', 'escrever'],
  presciso: ['preciso'],
  prescisa: ['precisa'],
  precizo: ['preciso'],
  preciza: ['precisa'],
  precisar: ['precisar'],
  disculpa: ['desculpa'],
  descupa: ['desculpa'],
  desulpa: ['desculpa'],
  respoosta: ['resposta'],
  respost: ['resposta'],
  perguunta: ['pergunta'],
  pergunt: ['pergunta'],
  chav: ['chave'],
  senh: ['senha'],
  usuaario: ['usuário'],
  usuario: ['usuário'],
  aparelh: ['aparelho'],
  baterya: ['bateria'],
  memoria: ['memória'],
  historico: ['histórico'],
  anonimo: ['anônimo'],
  anonima: ['anônima'],
  duvida: ['dúvida'],
  duvidas: ['dúvidas'],
  famiilia: ['família'],
  irmao: ['irmão'],
  irma: ['irmã'],
  mae: ['mãe'],
  almoço: ['almoço'],
  almoco: ['almoço'],
  almocar: ['almoçar'],
  onibus: ['ônibus'],
  medico: ['médico'],
  remedio: ['remédio'],
  saude: ['saúde'],
  portugues: ['português'],
  crianca: ['criança'],
  criancas: ['crianças'],
  abraco: ['abraço'],
  abracos: ['abraços'],
  parabens: ['parabéns'],
  vo: ['vou', 'avó', 'avô'],
  eh: ['é'],
  eai: ['e aí'],
  eaí: ['e aí'],
  bomdia: ['bom dia'],
  boatarde: ['boa tarde'],
  boanoite: ['boa noite'],
  tudobem: ['tudo bem'],
  tudocerto: ['tudo certo'],
  porfavor: ['por favor'],
  comcerteza: ['com certeza'],
  derepente: ['de repente'],
  denada: ['de nada'],
  ateamanha: ['até amanhã'],
  atelogo: ['até logo'],
  ateja: ['até já'],
  atemais: ['até mais'],
  porisso: ['por isso'],
  oque: ['o que'],
  emcasa: ['em casa'],
  nocaso: ['no caso'],
  semduvida: ['sem dúvida'],
  tudoótimo: ['tudo ótimo'],
  tudootimo: ['tudo ótimo'],
  comigo: ['comigo'],
  cumigo: ['comigo'],
  comtigo: ['contigo'],
  maisoumenos: ['mais ou menos'],
  depressa: ['depressa'],
  adepressa: ['depressa'],
  adevagar: ['devagar'],
  devaga: ['devagar'],
};

// Homógrafos reais do português que não devem ser marcados como erro automaticamente,
// mas recebem prioridade inteligente de acordo com a palavra anterior.
const CONTEXT_HOMOGRAPHS: Record<string, { accented: string; plain: string; accentedAfter: Set<string>; plainAfter: Set<string> }> = {
  esta: {
    accented: 'está',
    plain: 'esta',
    accentedAfter: new Set(['não', 'nao', 'ele', 'ela', 'você', 'voce', 'isso', 'tudo', 'onde', 'como', 'quem', 'já', 'ja', 'ainda', 'agora', 'também', 'tambem', 'que', 'mas', 'aqui', 'lá', 'la', 'só', 'so', 'sim', 'sempre', 'nunca', 'me', 'te', 'se', 'e', 'tá', 'ta']),
    plainAfter: new Set(['de', 'em', 'para', 'pra', 'por', 'com', 'a', 'sobre', 'nesta', 'desta', 'essa', 'toda']),
  },
  nos: {
    accented: 'nós',
    plain: 'nos',
    accentedAfter: new Set(['mas', 'e', 'que', 'quando', 'se', 'onde', 'só', 'so', 'já', 'ja', 'também', 'tambem', 'então', 'entao', 'porque']),
    plainAfter: new Set(['com', 'para', 'pra', 'em', 'de', 'sobre', 'entre', 'por', 'pela', 'pelo']),
  },
  da: {
    accented: 'dá',
    plain: 'da',
    accentedAfter: new Set(['não', 'nao', 'me', 'te', 'ele', 'ela', 'você', 'voce', 'isso', 'tudo', 'já', 'ja', 'ainda', 'sempre', 'nunca', 'se', 'quem']),
    plainAfter: new Set([]),
  },
  pode: {
    accented: 'pôde',
    plain: 'pode',
    accentedAfter: new Set(['ontem', 'não', 'nao', 'nem', 'nunca']),
    plainAfter: new Set(['você', 'voce', 'ele', 'ela', 'gente', 'pode', 'já', 'ja', 'sim']),
  },
  pais: {
    accented: 'país',
    plain: 'pais',
    accentedAfter: new Set(['no', 'do', 'ao', 'um', 'este', 'esse', 'nosso', 'todo', 'outro', 'cada', 'pelo']),
    plainAfter: new Set(['meus', 'seus', 'os', 'nossos', 'dos', 'aos', 'com']),
  },
  e: {
    accented: 'é',
    plain: 'e',
    accentedAfter: new Set(['não', 'nao', 'ele', 'ela', 'você', 'voce', 'isso', 'tudo', 'o', 'que', 'qual', 'quem', 'aqui', 'lá', 'la', 'já', 'ja', 'também', 'tambem', 'hoje', 'agora', 'sempre', 'nunca', 'só', 'so', 'claro', 'sim', 'mas']),
    plainAfter: new Set([]),
  },
  por: {
    accented: 'pôr',
    plain: 'por',
    accentedAfter: new Set(['vou', 'vai', 'vamos', 'pode', 'posso', 'quero', 'para', 'pra', 'depois', 'sem']),
    plainAfter: new Set([]),
  },
};

// Bigramas conversacionais PT-BR (palavra anterior -> próximas palavras mais prováveis)
const PT_BR_BIGRAMS: Record<string, string[]> = {
  bom: ['dia', 'trabalho', 'descanso', 'saber', 'mesmo'],
  boa: ['noite', 'tarde', 'sorte', 'ideia', 'viagem'],
  tudo: ['bem', 'certo', 'ótimo', 'pronto', 'tranquilo'],
  por: ['favor', 'que', 'isso', 'enquanto', 'aqui'],
  com: ['certeza', 'você', 'ele', 'ela', 'tudo'],
  de: ['nada', 'acordo', 'repente', 'verdade', 'volta'],
  não: ['sei', 'tenho', 'posso', 'vai', 'consigo'],
  nao: ['sei', 'tenho', 'posso', 'vai', 'consigo'],
  eu: ['vou', 'estou', 'sei', 'acho', 'não'],
  você: ['está', 'vai', 'pode', 'quer', 'viu'],
  vc: ['está', 'vai', 'pode', 'quer', 'viu'],
  ele: ['está', 'vai', 'disse', 'mandou', 'foi'],
  ela: ['está', 'vai', 'disse', 'mandou', 'foi'],
  vou: ['ver', 'fazer', 'mandar', 'sair', 'dormir'],
  estou: ['bem', 'indo', 'chegando', 'trabalhando', 'em'],
  tô: ['bem', 'indo', 'chegando', 'aqui', 'em'],
  está: ['tudo', 'bem', 'funcionando', 'certo', 'ótimo'],
  vai: ['dar', 'ser', 'ficar', 'fazer', 'chegar'],
  vamos: ['ver', 'fazer', 'conversar', 'sair', 'combinar'],
  até: ['amanhã', 'logo', 'mais', 'já', 'daqui'],
  obrigado: ['por', 'mesmo', 'pela', 'pelo', 'de'],
  obrigada: ['por', 'mesmo', 'pela', 'pelo', 'de'],
  muito: ['obrigado', 'bom', 'bem', 'obrigada', 'legal'],
  que: ['bom', 'legal', 'isso', 'você', 'horas'],
  como: ['você', 'vai', 'está', 'assim', 'foi'],
  onde: ['você', 'está', 'fica', 'foi', 'vai'],
  quando: ['você', 'puder', 'quiser', 'chegar', 'der'],
  pode: ['ser', 'deixar', 'mandar', 'falar', 'ligar'],
  posso: ['te', 'ir', 'ver', 'fazer', 'mandar'],
  quero: ['ver', 'saber', 'falar', 'dizer', 'ir'],
  preciso: ['de', 'fazer', 'ver', 'falar', 'ir'],
  tenho: ['que', 'certeza', 'tempo', 'um', 'uma'],
  acho: ['que', 'melhor', 'bom', 'legal', 'mesmo'],
  sei: ['não', 'que', 'lá', 'sim', 'como'],
  só: ['um', 'para', 'que', 'isso', 'agora'],
  já: ['cheguei', 'mandei', 'vi', 'sei', 'está'],
  ainda: ['não', 'está', 'tenho', 'bem', 'aqui'],
  mas: ['não', 'eu', 'você', 'tudo', 'acho'],
  se: ['você', 'quiser', 'puder', 'der', 'for'],
  em: ['casa', 'breve', 'paz', 'silêncio', 'contato'],
  no: ['caso', 'trabalho', 'celular', 'app', 'momento'],
  na: ['verdade', 'hora', 'mesa', 'rua', 'frente'],
  para: ['você', 'fazer', 'ver', 'mim', 'tudo'],
  pra: ['você', 'fazer', 'ver', 'mim', 'tudo'],
  o: ['que', 'meu', 'seu', 'teclado', 'app'],
  a: ['gente', 'mensagem', 'sua', 'minha', 'hora'],
  um: ['abraço', 'pouco', 'beijo', 'momento', 'teste'],
  uma: ['mensagem', 'coisa', 'hora', 'vez', 'dica'],
  me: ['manda', 'avisa', 'liga', 'fala', 'responde'],
  te: ['aviso', 'mando', 'ligo', 'chamo', 'falo'],
  sem: ['problema', 'dúvida', 'erro', 'sinal', 'pressa'],
  mais: ['tarde', 'ou', 'uma', 'um', 'cedo'],
  manda: ['um', 'uma', 'áudio', 'foto', 'mensagem'],
  fica: ['tranquilo', 'bem', 'com', 'aqui', 'fácil'],
  foi: ['mal', 'bom', 'ótimo', 'bem', 'rápido'],
  fazer: ['isso', 'um', 'uma', 'parte', 'agora'],
  cheguei: ['em', 'agora', 'bem', 'aqui', 'lá'],
  hoje: ['está', 'vou', 'não', 'de', 'à'],
  amanhã: ['eu', 'vou', 'a', 'cedinho', 'mesmo'],
  agora: ['está', 'sim', 'não', 'vou', 'mesmo'],
  aqui: ['está', 'tudo', 'em', 'agora', 'mesmo'],
  oi: ['tudo', 'bom', 'boa', 'como', 'amigo'],
  olá: ['tudo', 'bom', 'boa', 'como', 'amigo'],
  desculpa: ['pelo', 'a', 'não', 'demora', 'eu'],
  combinado: ['então', 'até', 'amanhã', 'pode', 'obrigado'],
  sim: ['claro', 'pode', 'com', 'estou', 'tudo'],
  claro: ['que', 'pode', 'estou', 'sim', 'vou'],
  talvez: ['eu', 'não', 'sim', 'amanhã', 'depois'],
  estava: ['pensando', 'esperando', 'falando', 'vendo', 'aqui'],
  depois: ['te', 'eu', 'a', 'me', 'disso'],
  antes: ['de', 'que', 'disso', 'eu', 'não'],
  sobre: ['isso', 'o', 'a', 'você', 'aquilo'],
  entre: ['em', 'os', 'as', 'nós', 'eles'],
  cadê: ['você', 'o', 'a', 'ele', 'ela'],
  meu: ['amigo', 'deus', 'celular', 'contato', 'nome'],
  minha: ['mãe', 'vida', 'amiga', 'casa', 'família'],
  nosso: ['app', 'grupo', 'contato', 'teste', 'time'],
  nossa: ['conversa', 'vida', 'mãe', 'que', 'isso'],
  melhor: ['assim', 'ainda', 'jeito', 'forma', 'mesmo'],
  igual: ['a', 'ao', 'antes', 'o', 'você'],
  tamo: ['junto'],
  deu: ['certo', 'tudo', 'bom', 'erro', 'para'],
  faz: ['sentido', 'um', 'favor', 'isso', 'parte'],
  quer: ['falar', 'ver', 'saber', 'ir', 'testar'],
  será: ['que', 'mesmo', 'bom', 'isso', 'ele'],
  toda: ['vez', 'hora', 'a', 'vida', 'semana'],
  todo: ['mundo', 'dia', 'tempo', 'o', 'momento'],
  alguma: ['coisa', 'dúvida', 'novidade', 'hora', 'mensagem'],
  nenhum: ['problema', 'erro', 'aviso', 'sinal', 'contato'],
  nenhuma: ['mensagem', 'notificação', 'dúvida', 'novidade', 'falha'],
  outra: ['vez', 'coisa', 'pessoa', 'hora', 'mensagem'],
  outro: ['dia', 'lado', 'contato', 'celular', 'jeito'],
};

// Palavras essenciais do app e da fala cotidiana garantidas com bom peso
const CORE_BOOST_WORDS: [string, number][] = [
  ['que', 1000], ['não', 998], ['de', 995], ['você', 992], ['eu', 990], ['um', 986], ['uma', 984],
  ['para', 980], ['com', 976], ['se', 972], ['em', 970], ['por', 968], ['mais', 964],
  ['como', 960], ['mas', 958], ['está', 956], ['foi', 952], ['ele', 948], ['ela', 945],
  ['isso', 942], ['tem', 940], ['muito', 938], ['bem', 936], ['sim', 934], ['bom', 932],
  ['boa', 930], ['dia', 928], ['noite', 926], ['tarde', 924], ['tudo', 922], ['aqui', 920],
  ['agora', 918], ['hoje', 916], ['amanhã', 914], ['já', 912], ['só', 910], ['lá', 908],
  ['até', 906], ['também', 904], ['obrigado', 902], ['obrigada', 898], ['oi', 896], ['olá', 894],
  ['ok', 892], ['tá', 890], ['tô', 888], ['né', 886], ['aí', 884], ['cadê', 882],
  ['pra', 880], ['vou', 888], ['vai', 886], ['estou', 886], ['fazer', 884], ['pode', 882],
  ['quero', 878], ['preciso', 876], ['certeza', 874], ['verdade', 872], ['beleza', 870],
  ['valeu', 868], ['falou', 866], ['desculpa', 864], ['favor', 862], ['tranquilo', 860],
  ['perfeito', 858], ['ótimo', 856], ['ótima', 854], ['legal', 852], ['combinado', 850],
  ['saudade', 848], ['saudades', 848], ['abraço', 846], ['abraços', 844], ['beijo', 844], ['beijos', 842],
  ['porquê', 830], ['porque', 888], ['vocês', 868], ['estão', 865], ['nós', 862], ['nos', 860],
  ['mensagem', 890], ['mensagens', 878], ['conversa', 875], ['conversas', 860],
  ['notificação', 862], ['notificações', 860], ['sugestão', 855], ['sugestões', 855],
  ['correção', 855], ['correções', 850], ['teclado', 870], ['corretor', 855],
  ['contato', 875], ['contatos', 865], ['celular', 870], ['celulares', 855],
  ['privacidade', 865], ['segurança', 865], ['criptografia', 860], ['criptografado', 845],
  ['criptografada', 845], ['anônimo', 855], ['anônima', 850], ['anonimato', 845],
  ['desvincular', 845], ['desvinculou', 840], ['desvinculado', 840], ['desvinculada', 840],
  ['silenciosamente', 835], ['verificação', 850], ['configuração', 850], ['configurações', 850],
  ['atualização', 845], ['aplicativo', 855], ['servidor', 845], ['conexão', 855],
  ['online', 865], ['offline', 865], ['sandbox', 835], ['selo', 875], ['selochat', 865],
  ['pix', 850], ['app', 855], ['chat', 850], ['chats', 835], ['link', 840], ['site', 835],
  ['wifi', 835], ['email', 835], ['áudio', 865], ['áudios', 850], ['vídeo', 860], ['vídeos', 845],
  ['foto', 865], ['fotos', 850], ['ligação', 855], ['chamada', 855], ['chave', 850], ['chaves', 840],
  ['senha', 855], ['número', 855], ['código', 850], ['funcionando', 865], ['funciona', 865],
  ['funcionou', 860], ['chegando', 860], ['mandando', 855], ['enviando', 855], ['respondendo', 850],
  ['ignorada', 830], ['ignorado', 830], ['ignorar', 835], ['correto', 855], ['correta', 850],
  ['corretamente', 850], ['excelente', 855], ['show', 840], ['tamo', 825], ['junto', 850],
  ['é', 950], ['à', 900], ['às', 860], ['dá', 850], ['vá', 830], ['pôr', 830], ['pôde', 825],
];

export function stripAccents(str: string): string {
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function collapseRepeats(str: string): string {
  return str.replace(/(.)\1{2,}/g, '$1$1');
}

function collapseAllRepeats(str: string): string {
  return str.replace(/(.)\1+/g, '$1');
}

/**
 * Gera chave fonética leve para português brasileiro (pega x/ch, ss/ç/sc/s/z,
 * g/j antes de e/i, c/qu/k, m/n final ou antes de p/b, l/u final, h inicial mudo,
 * vogais finais átonas e/i e o/u, e letras dobradas).
 */
function ptBrPhoneticKey(raw: string): string {
  let s = stripAccents(raw);
  if (!s) return '';
  s = s.replace(/^h+/, '');
  s = s.replace(/ph/g, 'f');
  s = s.replace(/ch/g, 'x');
  s = s.replace(/sh/g, 'x');
  s = s.replace(/sc(?=[ei])/g, 's');
  s = s.replace(/xc(?=[ei])/g, 's');
  s = s.replace(/c(?=[ei])/g, 's');
  s = s.replace(/qu(?=[ei])/g, 'k');
  s = s.replace(/gu(?=[ei])/g, 'g');
  s = s.replace(/c(?=[aou])/g, 'k');
  s = s.replace(/z/g, 's');
  s = s.replace(/g(?=[ei])/g, 'j');
  s = s.replace(/m(?=[pb]|$)/g, 'n');
  s = s.replace(/l$/g, 'u');
  s = s.replace(/e$/g, 'i');
  s = s.replace(/o$/g, 'u');
  s = s.replace(/(.)\1+/g, '$1');
  return s;
}

function matchCasing(suggestion: string, rawWord: string): string {
  if (!rawWord || !suggestion) return suggestion;
  const first = rawWord[0];
  const isAllUpper =
    rawWord.length > 1 && rawWord === rawWord.toUpperCase() && rawWord !== rawWord.toLowerCase();
  if (isAllUpper) return suggestion.toUpperCase();
  if (first === first.toUpperCase() && first !== first.toLowerCase()) {
    return suggestion.charAt(0).toUpperCase() + suggestion.slice(1);
  }
  return suggestion;
}

interface TrieEntry {
  word: string;
  score: number;
}

interface TrieNode {
  children: Map<string, TrieNode>;
  top: TrieEntry[];
}

const MAX_TRIE_NODE_TOP = 8;

class PrefixIndex {
  private root: TrieNode = { children: new Map(), top: [] };

  private pushTop(node: TrieNode, word: string, score: number) {
    const top = node.top;
    for (let i = 0; i < top.length; i++) {
      if (top[i].word === word) {
        if (score > top[i].score) {
          top[i].score = score;
          top.sort((a, b) => b.score - a.score);
        }
        return;
      }
    }
    if (top.length < MAX_TRIE_NODE_TOP) {
      top.push({ word, score });
      top.sort((a, b) => b.score - a.score);
    } else if (score > top[top.length - 1].score) {
      top[top.length - 1] = { word, score };
      top.sort((a, b) => b.score - a.score);
    }
  }

  insert(key: string, displayWord: string, score: number) {
    let node = this.root;
    for (let i = 0; i < key.length; i++) {
      const char = key[i];
      let child = node.children.get(char);
      if (!child) {
        child = { children: new Map(), top: [] };
        node.children.set(char, child);
      }
      node = child;
      this.pushTop(node, displayWord, score);
    }
  }

  findPrefixEntries(prefixKey: string, maxResults = 6): TrieEntry[] {
    let node = this.root;
    for (let i = 0; i < prefixKey.length; i++) {
      const child = node.children.get(prefixKey[i]);
      if (!child) return [];
      node = child;
    }
    return node.top.slice(0, maxResults);
  }
}

interface PrecomputedEntry {
  word: string;
  stripped: string;
  len: number;
  freq: number;
}

function isNeighbor(c1: string, c2: string): boolean {
  const n = QWERTY_NEIGHBORS[c1];
  return n !== undefined && n.indexOf(c2) !== -1;
}

function isPhoneticSwap(c1: string, c2: string, atEnd: boolean): boolean {
  return (
    (c1 === 'e' && c2 === 'i') ||
    (c1 === 'i' && c2 === 'e') ||
    (c1 === 'o' && c2 === 'u') ||
    (c1 === 'u' && c2 === 'o') ||
    (c1 === 's' && c2 === 'z') ||
    (c1 === 'z' && c2 === 's') ||
    (c1 === 's' && c2 === 'c') ||
    (c1 === 'c' && c2 === 's') ||
    (c1 === 's' && c2 === 'x') ||
    (c1 === 'x' && c2 === 's') ||
    (c1 === 'x' && c2 === 'c') ||
    (c1 === 'c' && c2 === 'x') ||
    (c1 === 'g' && c2 === 'j') ||
    (c1 === 'j' && c2 === 'g') ||
    (c1 === 'm' && c2 === 'n') ||
    (c1 === 'n' && c2 === 'm') ||
    (atEnd && ((c1 === 'u' && c2 === 'l') || (c1 === 'l' && c2 === 'u')))
  );
}

function weightedDamerauDistance(s1: string, s2: string): number {
  const m = s1.length;
  const n = s2.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[][] = [];
  for (let i = 0; i <= m; i++) {
    dp[i] = [i];
  }
  for (let j = 0; j <= n; j++) {
    dp[0][j] = j;
  }

  for (let i = 1; i <= m; i++) {
    const c1 = s1[i - 1];
    for (let j = 1; j <= n; j++) {
      const c2 = s2[j - 1];
      let subCost = 1.0;

      if (c1 === c2) {
        subCost = 0;
      } else if (isPhoneticSwap(c1, c2, i === m || j === n)) {
        subCost = 0.35;
      } else if (isNeighbor(c1, c2)) {
        subCost = 0.45;
      }

      // Deletar/inserir letra repetida (ex: "menssagem", "obriigado", "prossesso") custa bem menos
      const delCost = i > 1 && s1[i - 1] === s1[i - 2] ? 0.32 : 1.0;
      const insCost = j > 1 && s2[j - 1] === s2[j - 2] ? 0.35 : 1.0;

      let min = Math.min(
        dp[i - 1][j] + delCost,
        dp[i][j - 1] + insCost,
        dp[i - 1][j - 1] + subCost
      );

      if (i > 1 && j > 1 && c1 === s2[j - 2] && s1[i - 2] === c2) {
        min = Math.min(min, dp[i - 2][j - 2] + 0.4);
      }

      dp[i][j] = min;
    }
  }

  // Penaliza levemente troca da 1ª letra quando não for fonética nem tecla vizinha
  let extra = 0;
  if (s1[0] !== s2[0] && !isPhoneticSwap(s1[0], s2[0], false) && !isNeighbor(s1[0], s2[0])) {
    extra = 0.18;
  }

  return dp[m][n] + extra;
}

function generateDeletes(word: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < word.length; i++) {
    out.push(word.slice(0, i) + word.slice(i + 1));
  }
  return out;
}

class SeloSpellEngine {
  private strippedTrie = new PrefixIndex();
  private unaccentedMap = new Map<string, { word: string; score: number }[]>();
  private wordSet = new Set<string>();
  private entries: PrecomputedEntry[] = [];
  private entryIndexByWord = new Map<string, number>();
  private delete1Map = new Map<string, number[]>();
  private phoneticMap = new Map<string, number[]>();
  private learnedScores = new Map<string, number>();
  private avoidedSuggestions = new Map<string, Set<string>>();
  private initialized = false;

  constructor() {
    this.init();
  }

  private init() {
    this.strippedTrie = new PrefixIndex();
    this.unaccentedMap = new Map();
    this.wordSet = new Set();
    this.entries = [];
    this.entryIndexByWord = new Map();
    this.delete1Map = new Map();
    this.phoneticMap = new Map();

    const bestScores = new Map<string, number>();

    // 1. Dicionário offline PT-BR validado (16.000 palavras por frequência real)
    const dictWords = PT_BR_FREQ_WORDS_RAW.split(' ');
    const total = dictWords.length || 1;
    for (let i = 0; i < dictWords.length; i++) {
      const w = dictWords[i];
      if (!w) continue;
      // Curva logarítmica suave: rank 0 -> 960, rank 1000 -> ~690, rank 16000 -> ~410
      const ratio = i / total;
      const score = Math.round(960 - 550 * Math.pow(ratio, 0.42));
      bestScores.set(w, score);
    }

    // 2. Ajustes prioritários para vocabulário de conversa e recursos do SeloChat
    for (const [w, score] of CORE_BOOST_WORDS) {
      const lower = w.toLowerCase();
      bestScores.set(lower, Math.max(bestScores.get(lower) || 0, score));
    }

    // 3. Reaplica apenas aprendizado efêmero da sessão atual (RAM)
    for (const [lower, score] of this.learnedScores) {
      bestScores.set(lower, Math.max(bestScores.get(lower) || 0, score));
    }

    for (const [lower, score] of bestScores) {
      this.upsertWord(lower, score, true);
    }
    this.initialized = true;
  }

  private addToIndexMap(map: Map<string, number[]>, key: string, entryIdx: number, cap = 16) {
    if (!key) return;
    let bucket = map.get(key);
    if (!bucket) {
      bucket = [entryIdx];
      map.set(key, bucket);
      return;
    }
    if (bucket.includes(entryIdx)) return;
    if (bucket.length < cap) {
      bucket.push(entryIdx);
      return;
    }
    // Mantém sempre as palavras mais frequentes no bucket quando cheio
    let minPos = 0;
    let minFreq = this.entries[bucket[0]].freq;
    for (let i = 1; i < bucket.length; i++) {
      const f = this.entries[bucket[i]].freq;
      if (f < minFreq) {
        minFreq = f;
        minPos = i;
      }
    }
    if (this.entries[entryIdx].freq > minFreq) {
      bucket[minPos] = entryIdx;
    }
  }

  private upsertWord(lower: string, score: number, indexForFuzzy = true) {
    const stripped = stripAccents(lower);
    this.wordSet.add(lower);
    this.strippedTrie.insert(stripped, lower, score);

    let entryIdx = this.entryIndexByWord.get(lower);
    if (entryIdx !== undefined) {
      if (score > this.entries[entryIdx].freq) {
        this.entries[entryIdx].freq = score;
      }
    } else {
      entryIdx = this.entries.length;
      this.entryIndexByWord.set(lower, entryIdx);
      this.entries.push({ word: lower, stripped, len: stripped.length, freq: score });
    }

    if (indexForFuzzy && stripped.length >= 2 && stripped.length <= 16) {
      const pKey = ptBrPhoneticKey(lower);
      this.addToIndexMap(this.phoneticMap, pKey, entryIdx, 18);

      // SymSpell delete-1 para palavras de 3..14 letras (núcleo de alto uso + palavras aprendidas em RAM)
      if (stripped.length >= 3 && stripped.length <= 14) {
        if (score >= 540 || !this.initialized || this.learnedScores.has(lower)) {
          for (let i = 0; i < stripped.length; i++) {
            const del = stripped.slice(0, i) + stripped.slice(i + 1);
            this.addToIndexMap(this.delete1Map, del, entryIdx, 12);
          }
        }
      }
    }

    const existing = this.unaccentedMap.get(stripped) || [];
    const found = existing.find((item) => item.word === lower);
    if (found) {
      if (score > found.score) found.score = score;
    } else {
      existing.push({ word: lower, score });
    }
    existing.sort((a, b) => b.score - a.score);
    this.unaccentedMap.set(stripped, existing);
  }

  /**
   * Aprende palavras digitadas pelo usuário APENAS em memória RAM efêmera da sessão
   * (zero escrita em disco/localStorage) para melhorar sugestões futuras e respeitar seu vocabulário.
   */
  learnWord(rawWord: string, explicitConfirm = false) {
    if (!rawWord) return;
    const cleaned = rawWord.replace(/^[^a-zA-ZÀ-ÿ]+|[^a-zA-ZÀ-ÿ-]+$/g, '').trim();
    if (cleaned.length < 2 || cleaned.length > 32) return;
    if (/^https?:\/\/|\d|@/i.test(cleaned)) return;

    const lower = cleaned.toLowerCase();
    const stripped = stripAccents(lower);

    if (!explicitConfirm) {
      if (CHAT_ABBREVIATIONS[lower] || COMMON_TYPO_FIXES[lower]) return;
      const accentCandidates = this.unaccentedMap.get(stripped);
      if (accentCandidates && accentCandidates.length > 0 && accentCandidates[0].word !== lower) {
        return;
      }
    }

    const prevLearned = this.learnedScores.get(lower);
    const baseScore = this.wordSet.has(lower) ? 900 : 810;
    const nextScore = Math.min(1080, (prevLearned ?? baseScore) + (explicitConfirm ? 90 : 45));
    this.learnedScores.set(lower, nextScore);
    this.upsertWord(lower, nextScore, true);
  }

  learnFromText(text: string) {
    if (!text || !text.trim()) return;
    const tokens = text.split(/\s+/);
    for (const token of tokens) {
      this.learnWord(token, false);
    }
  }

  avoidCorrection(rawWord: string, unwantedSuggestion: string) {
    if (!rawWord || !unwantedSuggestion) return;
    const key = rawWord.toLowerCase();
    let set = this.avoidedSuggestions.get(key);
    if (!set) {
      set = new Set();
      this.avoidedSuggestions.set(key, set);
    }
    set.add(unwantedSuggestion.toLowerCase());
  }

  forgetLearnedMemory() {
    this.learnedScores.clear();
    this.avoidedSuggestions.clear();
    this.init();
  }

  extractWordAtCursor(text: string, cursorIndex: number): { word: string; start: number; end: number } {
    if (!text || cursorIndex < 0) return { word: '', start: 0, end: 0 };

    const safeCursor = Math.min(Math.max(0, cursorIndex), text.length);
    const isWordChar = (char: string) => /[\p{L}\p{M}0-9_-]/u.test(char);

    let start = safeCursor;
    while (start > 0 && isWordChar(text[start - 1])) {
      start--;
    }

    let end = safeCursor;
    while (end < text.length && isWordChar(text[end])) {
      end++;
    }

    const word = text.slice(start, end);
    return { word, start, end };
  }

  private extractPreviousWord(text: string, beforeIndex: number): string {
    if (!text || beforeIndex <= 0) return '';
    const slice = text.slice(0, beforeIndex).trimEnd();
    if (!slice) return '';
    // Se há pontuação final de frase logo antes, não carrega contexto da frase anterior
    if (/[.!?\n]$/.test(slice)) return '';
    const match = slice.match(/([\p{L}\p{M}]+)$/u);
    return match ? match[1].toLowerCase() : '';
  }

  private getBigramSet(prevWord: string): Map<string, number> {
    const map = new Map<string, number>();
    if (!prevWord) return map;
    const list = PT_BR_BIGRAMS[prevWord] || PT_BR_BIGRAMS[stripAccents(prevWord)];
    if (!list) return map;
    for (let i = 0; i < list.length; i++) {
      const clean = list[i].toLowerCase();
      map.set(clean, 1 - i * 0.14);
    }
    return map;
  }

  private trySplitCompoundWord(unaccented: string): string | null {
    if (unaccented.length < 5 || unaccented.length > 18) return null;
    let best: { phrase: string; score: number } | null = null;
    for (let cut = 2; cut <= unaccented.length - 2; cut++) {
      const leftRaw = unaccented.slice(0, cut);
      const rightRaw = unaccented.slice(cut);
      const leftCands = this.unaccentedMap.get(leftRaw);
      const rightCands = this.unaccentedMap.get(rightRaw);
      if (!leftCands || !rightCands || leftCands.length === 0 || rightCands.length === 0) continue;
      const l = leftCands[0];
      const r = rightCands[0];
      // Só sugere divisão quando ambas as partes são palavras realmente muito comuns
      if (l.score < 760 || r.score < 760) continue;
      const combinedScore = l.score + r.score;
      if (!best || combinedScore > best.score) {
        best = { phrase: `${l.word} ${r.word}`, score: combinedScore };
      }
    }
    return best ? best.phrase : null;
  }

  private collectFuzzyCandidates(unaccented: string, prevBigrams: Map<string, number>): { word: string; score: number }[] {
    const candidateIndices = new Set<number>();
    const forms = [unaccented];
    const collapsed2 = collapseRepeats(unaccented);
    const collapsed1 = collapseAllRepeats(unaccented);
    if (collapsed2 !== unaccented) forms.push(collapsed2);
    if (collapsed1 !== collapsed2 && collapsed1 !== unaccented && collapsed1.length >= 2) forms.push(collapsed1);

    for (const form of forms) {
      // 1. Correspondência exata via forma colapsada (ex: "voceee" -> "você", "muuito" -> "muito")
      const exactAcc = this.unaccentedMap.get(form);
      if (exactAcc) {
        for (const item of exactAcc) {
          const idx = this.entryIndexByWord.get(item.word);
          if (idx !== undefined) candidateIndices.add(idx);
        }
      }

      // 2. Esqueleto fonético PT-BR (O(1))
      const pKey = ptBrPhoneticKey(form);
      const pBucket = this.phoneticMap.get(pKey);
      if (pBucket) {
        for (const idx of pBucket) candidateIndices.add(idx);
      }

      // 3. SymSpell delete-1 (pega deleção, inserção, substituição e transposição em O(1))
      const selfDelBucket = this.delete1Map.get(form);
      if (selfDelBucket) {
        for (const idx of selfDelBucket) candidateIndices.add(idx);
      }
      if (form.length >= 3 && form.length <= 15) {
        const dels = generateDeletes(form);
        for (let d = 0; d < dels.length; d++) {
          const del = dels[d];
          const delEntryBucket = this.unaccentedMap.get(del);
          if (delEntryBucket) {
            for (const item of delEntryBucket) {
              const idx = this.entryIndexByWord.get(item.word);
              if (idx !== undefined) candidateIndices.add(idx);
            }
          }
          const crossBucket = this.delete1Map.get(del);
          if (crossBucket) {
            for (const idx of crossBucket) candidateIndices.add(idx);
          }
        }
      }
    }

    const wordLen = unaccented.length;
    const maxAllowedDistance = wordLen <= 3 ? 1.15 : wordLen <= 5 ? 1.75 : wordLen <= 8 ? 2.35 : 2.85;
    const ranked: { word: string; score: number }[] = [];

    for (const idx of candidateIndices) {
      const entry = this.entries[idx];
      if (!entry) continue;
      if (Math.abs(entry.len - wordLen) > (wordLen >= 6 ? 3 : 2)) continue;

      let bestDist = weightedDamerauDistance(unaccented, entry.stripped);
      if (collapsed2 !== unaccented) {
        bestDist = Math.min(bestDist, weightedDamerauDistance(collapsed2, entry.stripped) + 0.15);
      }
      if (collapsed1 !== unaccented && collapsed1.length >= 2) {
        bestDist = Math.min(bestDist, weightedDamerauDistance(collapsed1, entry.stripped) + 0.25);
      }

      if (bestDist <= maxAllowedDistance) {
        const bigramBoost = (prevBigrams.get(entry.word) || 0) * 0.55;
        const rankingScore = (entry.freq / 1000) * 1.45 - bestDist * 1.25 + bigramBoost;
        ranked.push({ word: entry.word, score: rankingScore });
      }
    }

    ranked.sort((a, b) => b.score - a.score);
    return ranked;
  }

  private rankPrefixSuggestions(
    prefixKey: string,
    excludeLower: string,
    prevBigrams: Map<string, number>,
    limit = 4
  ): string[] {
    const entries = this.strippedTrie.findPrefixEntries(prefixKey, MAX_TRIE_NODE_TOP);
    if (entries.length === 0 && prevBigrams.size === 0) return [];

    const scored = new Map<string, number>();
    for (const item of entries) {
      if (item.word === excludeLower) continue;
      const boost = (prevBigrams.get(item.word) || 0) * 260;
      scored.set(item.word, Math.max(scored.get(item.word) || 0, item.score + boost));
    }

    // Injeta bigramas contextuais que começam com o prefixo mesmo se não estavam no top-8 do nó
    if (prevBigrams.size > 0) {
      for (const [bw, weight] of prevBigrams) {
        if (bw === excludeLower) continue;
        if (stripAccents(bw).startsWith(prefixKey)) {
          const base = 920 + weight * 260;
          scored.set(bw, Math.max(scored.get(bw) || 0, base));
        }
      }
    }

    return Array.from(scored.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([w]) => w);
  }

  analyze(text: string, cursorIndex: number): SpellCheckResult | null {
    const safeCursor = Math.min(Math.max(0, cursorIndex), text ? text.length : 0);
    const { word, start, end } = this.extractWordAtCursor(text, safeCursor);

    // 0. Previsão de próxima palavra quando o cursor está após espaço
    if (!word) {
      if (!text || safeCursor === 0) return null;
      const prevChar = text[safeCursor - 1];
      if (prevChar !== ' ') return null;
      const prevWord = this.extractPreviousWord(text, safeCursor);
      if (!prevWord) return null;
      const nextList = PT_BR_BIGRAMS[prevWord] || PT_BR_BIGRAMS[stripAccents(prevWord)];
      if (!nextList || nextList.length === 0) return null;
      const unique = Array.from(new Set(nextList)).slice(0, 3);
      return {
        rawWord: '',
        normalizedWord: '',
        hasError: false,
        isValid: true,
        isPrefix: true,
        primarySuggestion: unique[0],
        suggestions: unique,
        startIndex: safeCursor,
        endIndex: safeCursor,
      };
    }

    if (/^https?:\/\/|^\d+$|@/i.test(word)) return null;

    const lower = word.toLowerCase();
    const unaccented = stripAccents(lower);
    const prevWord = this.extractPreviousWord(text, start);
    const prevBigrams = this.getBigramSet(prevWord);

    const avoided = this.avoidedSuggestions.get(lower);
    const filterAvoided = (list: string[]) => {
      const seen = new Set<string>();
      const clean: string[] = [];
      for (const item of list) {
        if (!item) continue;
        const k = item.toLowerCase();
        if (avoided && avoided.has(k)) continue;
        if (seen.has(k)) continue;
        seen.add(k);
        clean.push(item);
      }
      return clean;
    };

    // Palavras de 1 letra: sugere "é" contextualmente e completa bigramas logo na 1ª letra ("Bom d" -> "dia")
    if (word.length === 1) {
      const prevUnaccented = stripAccents(prevWord);
      const bigramHits: string[] = [];
      if (prevBigrams.size > 0) {
        for (const [bw] of prevBigrams) {
          if (stripAccents(bw).startsWith(unaccented)) {
            bigramHits.push(matchCasing(bw, word));
          }
        }
      }
      if (
        lower === 'e' &&
        (CONTEXT_HOMOGRAPHS.e.accentedAfter.has(prevWord) ||
          CONTEXT_HOMOGRAPHS.e.accentedAfter.has(prevUnaccented) ||
          prevUnaccented === 'nao')
      ) {
        const sugs = filterAvoided([matchCasing('é', word), ...bigramHits]).slice(0, 3);
        if (sugs.length > 0) {
          return {
            rawWord: word,
            normalizedWord: lower,
            hasError: false,
            isValid: true,
            isPrefix: false,
            primarySuggestion: sugs[0],
            suggestions: sugs,
            startIndex: start,
            endIndex: end,
          };
        }
      }
      if (bigramHits.length > 0) {
        const sugs = filterAvoided(bigramHits).slice(0, 3);
        if (sugs.length > 0) {
          return {
            rawWord: word,
            normalizedWord: lower,
            hasError: false,
            isValid: false,
            isPrefix: true,
            primarySuggestion: sugs[0],
            suggestions: sugs,
            startIndex: start,
            endIndex: end,
          };
        }
      }
      return null;
    }

    // 1. Abreviações comuns de conversa
    const abbrevList = CHAT_ABBREVIATIONS[lower];
    if (abbrevList && abbrevList.length > 0) {
      const cased = abbrevList.map((w) => matchCasing(w, word));
      const sugs = filterAvoided(cased).slice(0, 3);
      if (sugs.length > 0) {
        const isOnlySelf = sugs.length === 1 && sugs[0].toLowerCase() === lower;
        return {
          rawWord: word,
          normalizedWord: lower,
          hasError: !isOnlySelf,
          isValid: isOnlySelf,
          isPrefix: false,
          primarySuggestion: sugs[0],
          suggestions: sugs,
          startIndex: start,
          endIndex: end,
        };
      }
    }

    // 2. Erros ortográficos/fonéticos/espaço faltando diretos
    const directFixes = COMMON_TYPO_FIXES[lower];
    if (directFixes && directFixes.length > 0) {
      const fixedPrimary = directFixes.filter((w) => w.toLowerCase() !== lower);
      if (fixedPrimary.length > 0) {
        const prefixMatches = this.rankPrefixSuggestions(unaccented, lower, prevBigrams, 3);
        const sugs = filterAvoided([
          ...fixedPrimary.map((w) => matchCasing(w, word)),
          ...prefixMatches.map((w) => matchCasing(w, word)),
        ]).slice(0, 3);
        if (sugs.length > 0) {
          return {
            rawWord: word,
            normalizedWord: lower,
            hasError: true,
            isValid: false,
            isPrefix: false,
            primarySuggestion: sugs[0],
            suggestions: sugs,
            startIndex: start,
            endIndex: end,
          };
        }
      }
    }

    // 3. Homógrafos sensíveis ao contexto ("esta"/"está", "nos"/"nós", "da"/"dá", "pode"/"pôde", "pais"/"país", "por"/"pôr")
    const homo = CONTEXT_HOMOGRAPHS[lower];
    if (homo) {
      const prevUnacc = stripAccents(prevWord);
      const preferAccented =
        (homo.accentedAfter.has(prevWord) || homo.accentedAfter.has(prevUnacc)) &&
        !homo.plainAfter.has(prevWord) &&
        !homo.plainAfter.has(prevUnacc);
      const primary = preferAccented ? homo.accented : homo.plain;
      const alt = preferAccented ? homo.plain : homo.accented;
      const sugs = filterAvoided([matchCasing(primary, word), matchCasing(alt, word)]).slice(0, 3);
      if (sugs.length > 0) {
        return {
          rawWord: word,
          normalizedWord: lower,
          hasError: false,
          isValid: true,
          isPrefix: false,
          primarySuggestion: sugs[0],
          suggestions: sugs,
          startIndex: start,
          endIndex: end,
        };
      }
    }

    // 4. Falta de acento exata (somente quando a forma sem acento NÃO é palavra válida diferente)
    const accentCandidates = this.unaccentedMap.get(unaccented);
    if (accentCandidates && accentCandidates.length > 0 && !this.wordSet.has(lower)) {
      const rankedAcc = [...accentCandidates].sort((a, b) => {
        const ba = (prevBigrams.get(a.word) || 0) * 260;
        const bb = (prevBigrams.get(b.word) || 0) * 260;
        return b.score + bb - (a.score + ba);
      });
      const topAccent = rankedAcc[0].word;
      const casedList = rankedAcc.slice(0, 2).map((item) => matchCasing(item.word, word));
      const prefixCompletions = this.rankPrefixSuggestions(unaccented, lower, prevBigrams, 3)
        .filter((w) => w !== topAccent)
        .map((w) => matchCasing(w, word));
      const sugs = filterAvoided([...casedList, ...prefixCompletions]).slice(0, 3);
      if (sugs.length > 0) {
        return {
          rawWord: word,
          normalizedWord: lower,
          hasError: true,
          isValid: false,
          isPrefix: false,
          primarySuggestion: sugs[0],
          suggestions: sugs,
          startIndex: start,
          endIndex: end,
        };
      }
    }

    // 5. Palavra válida no dicionário -> oferece variantes acentuadas ou continuações úteis
    if (this.wordSet.has(lower)) {
      const altAccent =
        accentCandidates && accentCandidates.length > 1
          ? accentCandidates
              .filter((c) => c.word !== lower && c.score >= 650)
              .map((c) => matchCasing(c.word, word))
          : [];
      const prefixCompletions = this.rankPrefixSuggestions(unaccented, lower, prevBigrams, 4).map(
        (w) => matchCasing(w, word)
      );
      const sugs = filterAvoided([...altAccent, ...prefixCompletions]).slice(0, 3);

      return {
        rawWord: word,
        normalizedWord: lower,
        hasError: false,
        isValid: true,
        isPrefix: sugs.length > 0,
        primarySuggestion: sugs[0] || word,
        suggestions: sugs.length > 0 ? sugs : [word],
        startIndex: start,
        endIndex: end,
      };
    }

    // 6. Prefixo válido (busca O(len) ignorando acentos + reforço de bigrama contextual)
    const prefixMatches = filterAvoided(
      this.rankPrefixSuggestions(unaccented, lower, prevBigrams, 4).map((w) => matchCasing(w, word))
    );
    if (prefixMatches.length > 0) {
      return {
        rawWord: word,
        normalizedWord: lower,
        hasError: false,
        isValid: false,
        isPrefix: true,
        primarySuggestion: prefixMatches[0],
        suggestions: prefixMatches.slice(0, 3),
        startIndex: start,
        endIndex: end,
      };
    }

    // 7. Correção fuzzy avançada (SymSpell delete-1 + fonética PT-BR + letras repetidas + Damerau ponderado por QWERTY)
    const bestCandidates = this.collectFuzzyCandidates(unaccented, prevBigrams);
    const splitSuggestion = this.trySplitCompoundWord(unaccented);

    const mergedRaw: string[] = [];
    if (bestCandidates.length > 0) {
      mergedRaw.push(matchCasing(bestCandidates[0].word, word));
    }
    if (splitSuggestion) {
      mergedRaw.push(matchCasing(splitSuggestion, word));
    }
    for (let i = 1; i < Math.min(bestCandidates.length, 4); i++) {
      mergedRaw.push(matchCasing(bestCandidates[i].word, word));
    }

    const topSuggestions = filterAvoided(mergedRaw).slice(0, 3);

    if (topSuggestions.length > 0) {
      return {
        rawWord: word,
        normalizedWord: lower,
        hasError: true,
        isValid: false,
        isPrefix: false,
        primarySuggestion: topSuggestions[0],
        suggestions: topSuggestions,
        startIndex: start,
        endIndex: end,
      };
    }

    return {
      rawWord: word,
      normalizedWord: lower,
      hasError: false,
      isValid: false,
      isPrefix: false,
      primarySuggestion: word,
      suggestions: [word],
      startIndex: start,
      endIndex: end,
    };
  }
}

export const seloSpellEngine = new SeloSpellEngine();
