// Motor Avançado de Correção, Autocompletar e Sugestões PT-BR do SeloChat
// 100% Offline, em memória RAM efêmera, sem envio de rede e sem histórico em disco.
// Apenas sugere palavras para o usuário tocar se quiser — nunca interfere no texto digitado.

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

const QWERTY_NEIGHBORS: Record<string, string[]> = {
  a: ['q', 'w', 's', 'z'],
  b: ['v', 'g', 'h', 'n'],
  c: ['x', 'd', 'f', 'v'],
  d: ['s', 'e', 'r', 'f', 'c', 'x'],
  e: ['w', 's', 'd', 'r', '3'],
  f: ['d', 'r', 't', 'g', 'v', 'c'],
  g: ['f', 't', 'y', 'h', 'b', 'v'],
  h: ['g', 'y', 'u', 'j', 'n', 'b'],
  i: ['u', 'j', 'k', 'o', '8'],
  j: ['h', 'u', 'i', 'k', 'm', 'n'],
  k: ['j', 'i', 'o', 'l', 'm'],
  l: ['k', 'o', 'p', 'ç'],
  m: ['n', 'j', 'k'],
  n: ['b', 'h', 'j', 'm'],
  o: ['i', 'k', 'l', 'p', '9', '0'],
  p: ['o', 'l', 'ç', '0'],
  q: ['1', 'w', 'a'],
  r: ['e', 'd', 'f', 't', '4', '5'],
  s: ['a', 'w', 'e', 'd', 'x', 'z'],
  t: ['r', 'f', 'g', 'y', '5', '6'],
  u: ['y', 'h', 'j', 'i', '7'],
  v: ['c', 'f', 'g', 'b'],
  w: ['q', 'a', 's', 'e', '2'],
  x: ['z', 's', 'd', 'c'],
  y: ['t', 'g', 'h', 'u', '6', '7'],
  z: ['a', 's', 'x'],
  ç: ['l', 'p'],
};

const CHAT_ABBREVIATIONS: Record<string, string> = {
  vc: 'você',
  vcs: 'vocês',
  tbm: 'também',
  tb: 'também',
  tamem: 'também',
  pq: 'porque',
  pqq: 'porque',
  oq: 'o que',
  hj: 'hoje',
  blz: 'beleza',
  obg: 'obrigado',
  obgd: 'obrigado',
  obgda: 'obrigada',
  td: 'tudo',
  tdo: 'tudo',
  ctz: 'certeza',
  msg: 'mensagem',
  msgs: 'mensagens',
  gnt: 'gente',
  vlw: 'valeu',
  flw: 'falou',
  dps: 'depois',
  agr: 'agora',
  cmg: 'comigo',
  cntg: 'contigo',
  qto: 'quanto',
  qta: 'quanta',
  dnd: 'de nada',
  dnada: 'de nada',
  tmj: 'tamo junto',
  fds: 'fim de semana',
  pfv: 'por favor',
  pfvr: 'por favor',
  mn: 'mano',
  miga: 'amiga',
  mdd: 'meu deus',
  nss: 'nossa',
  sdds: 'saudades',
  sdd: 'saudade',
  sqn: 'só que não',
  pdc: 'pode crer',
  pdp: 'pode pá',
  qnd: 'quando',
  qndo: 'quando',
  msm: 'mesmo',
  msmo: 'mesmo',
  kd: 'cadê',
  cade: 'cadê',
  bjs: 'beijos',
  bjo: 'beijo',
  abs: 'abraços',
  abr: 'abraço',
  amg: 'amigo',
  amga: 'amiga',
  hrs: 'horas',
  hr: 'hora',
  min: 'minuto',
  seg: 'segundo',
  vdd: 'verdade',
  nda: 'nada',
  slc: 'você é louco',
  pqp: 'nossa',
  att: 'atualização',
  zap: 'mensagem',
};

const COMMON_TYPO_FIXES: Record<string, string> = {
  voci: 'você',
  voce: 'você',
  voces: 'vocês',
  caza: 'casa',
  cazas: 'casas',
  faser: 'fazer',
  fasendo: 'fazendo',
  fais: 'faz',
  obirgado: 'obrigado',
  obrigadi: 'obrigado',
  obrigdo: 'obrigado',
  obrigad: 'obrigado',
  obrigadaa: 'obrigada',
  tambem: 'também',
  tambe: 'também',
  nao: 'não',
  naoo: 'não',
  ate: 'até',
  esta: 'está',
  estao: 'estão',
  entao: 'então',
  ja: 'já',
  so: 'só',
  la: 'lá',
  agua: 'água',
  rapido: 'rápido',
  rapida: 'rápida',
  facil: 'fácil',
  dificil: 'difícil',
  faciu: 'fácil',
  dificiu: 'difícil',
  legau: 'legal',
  braziu: 'brasil',
  comessar: 'começar',
  comecar: 'começar',
  comessou: 'começou',
  ancioso: 'ansioso',
  anciosa: 'ansiosa',
  geito: 'jeito',
  diser: 'dizer',
  viagen: 'viagem',
  homen: 'homem',
  concerteza: 'com certeza',
  derrepente: 'de repente',
  agentee: 'a gente',
  encomodo: 'incômodo',
  incomodo: 'incômodo',
  excessao: 'exceção',
  exceçao: 'exceção',
  paralizar: 'paralisar',
  mecher: 'mexer',
  chícara: 'xícara',
  xicara: 'xícara',
  enchada: 'enxada',
  ispero: 'espero',
  intender: 'entender',
  istudar: 'estudar',
  iscrever: 'escrever',
  isquecer: 'esquecer',
  tme: 'tem',
  qeu: 'que',
  qeur: 'quer',
  msagme: 'mensagem',
  deposi: 'depois',
  amgia: 'amiga',
  amgio: 'amigo',
  prossesso: 'processo',
  situaçao: 'situação',
  situacao: 'situação',
  coraçao: 'coração',
  coracao: 'coração',
  comunicaçao: 'comunicação',
  comunicacao: 'comunicação',
  informaçao: 'informação',
  informacao: 'informação',
  opçao: 'opção',
  opcao: 'opção',
  musica: 'música',
  historia: 'história',
  familia: 'família',
  politica: 'política',
  relogio: 'relógio',
  cafe: 'café',
  alcool: 'álcool',
  gratis: 'grátis',
  voçe: 'você',
  voçê: 'você',
  esqueser: 'esquecer',
  falara: 'falar',
  falaar: 'falar',
  ajduar: 'ajudar',
  ajdua: 'ajuda',
  certezaa: 'certeza',
  poblema: 'problema',
  pobrema: 'problema',
  probrema: 'problema',
  menas: 'menos',
  seje: 'seja',
  esteje: 'esteja',
  nois: 'nós',
  nos: 'nós',
  amanha: 'amanhã',
  sabado: 'sábado',
  terca: 'terça',
  proximo: 'próximo',
  proxima: 'próxima',
  ultimo: 'último',
  ultima: 'última',
  otimo: 'ótimo',
  otima: 'ótima',
  pessimo: 'péssimo',
  numero: 'número',
  codigo: 'código',
  audio: 'áudio',
  video: 'vídeo',
  telefon: 'telefone',
  celula: 'celular',
  enderec: 'endereço',
  endereco: 'endereço',
  alguem: 'alguém',
  ninguem: 'ninguém',
  tambm: 'também',
  porq: 'porque',
  porqu: 'porque',
  trabalh: 'trabalho',
  trabaho: 'trabalho',
  trabalando: 'trabalhando',
  chegano: 'chegando',
  falano: 'falando',
  fazeno: 'fazendo',
  quereno: 'querendo',
  sabeno: 'sabendo',
  comeno: 'comendo',
  dormino: 'dormindo',
  esperano: 'esperando',
  mandano: 'mandando',
  precisano: 'precisando',
  teclad: 'teclado',
  tecldo: 'teclado',
  mensagen: 'mensagem',
  convers: 'conversa',
  amig: 'amigo',
  brigada: 'obrigada',
  brigado: 'obrigado',
};

const CORE_PT_BR_WORDS: [string, number][] = [
  ['que', 1000], ['não', 995], ['de', 990], ['você', 985], ['um', 980], ['uma', 975],
  ['para', 970], ['com', 965], ['se', 960], ['em', 955], ['por', 950], ['mais', 945],
  ['como', 940], ['mas', 935], ['foi', 930], ['ao', 925], ['ele', 920], ['das', 915],
  ['tem', 910], ['à', 905], ['seu', 900], ['sua', 895], ['ou', 890], ['quando', 885],
  ['muito', 880], ['nos', 875], ['já', 870], ['eu', 865], ['também', 860], ['só', 855],
  ['pelo', 850], ['pela', 845], ['até', 840], ['isso', 835], ['ela', 830], ['entre', 825],
  ['depois', 820], ['sem', 815], ['mesmo', 810], ['aos', 805], ['ter', 800], ['seus', 795],
  ['suas', 790], ['quem', 785], ['me', 780], ['esse', 775], ['eles', 770], ['estão', 765],
  ['vocês', 755], ['tinha', 750], ['foram', 745], ['essa', 740], ['num', 735],
  ['nem', 730], ['meu', 720], ['às', 715], ['minha', 710], ['têm', 705],
  ['numa', 700], ['pelos', 695], ['elas', 690], ['qual', 685], ['nós', 680], ['lhe', 675],
  ['deles', 670], ['essas', 665], ['esses', 660], ['pelas', 655], ['este', 650], ['dele', 645],
  ['tu', 640], ['te', 635], ['vos', 625], ['lhes', 620], ['meus', 615],
  ['minhas', 610], ['teu', 605], ['tua', 600], ['teus', 595], ['tuas', 590], ['nosso', 585],
  ['nossa', 580], ['nossos', 575], ['nossas', 570], ['dela', 565], ['delas', 560], ['esta', 555],
  ['estes', 550], ['estas', 545], ['aquele', 540], ['aquela', 535], ['aqueles', 530],
  ['aquelas', 525], ['isto', 520], ['aquilo', 515], ['cadê', 810],

  // Verbos comuns
  ['está', 900], ['estou', 880], ['estamos', 860], ['estava', 840], ['estive', 800], ['estar', 850],
  ['fazer', 890], ['fazendo', 850], ['faz', 870], ['fiz', 830], ['fizemos', 820], ['fizeram', 810], ['fará', 750],
  ['tenho', 870], ['temos', 850], ['tive', 800], ['tivemos', 790], ['tendo', 770], ['terá', 750],
  ['vai', 890], ['vou', 885], ['vamos', 880], ['vão', 840], ['indo', 800], ['ir', 850], ['fui', 860], ['fomos', 840],
  ['ser', 880], ['sou', 870], ['somos', 860], ['era', 840], ['será', 810], ['sendo', 790],
  ['dizer', 830], ['diz', 820], ['disse', 815], ['dizendo', 800],
  ['falar', 850], ['falou', 820], ['falei', 810], ['falando', 800], ['falo', 800], ['fala', 820],
  ['ver', 840], ['viu', 820], ['vi', 810], ['vendo', 790], ['vejo', 800], ['vê', 790],
  ['dar', 830], ['deu', 820], ['dei', 800], ['dando', 780], ['dou', 780], ['dá', 810],
  ['saber', 840], ['sei', 830], ['sabe', 825], ['sabemos', 800], ['soube', 780], ['sabendo', 780],
  ['querer', 840], ['quero', 835], ['quer', 830], ['queremos', 810], ['quis', 790], ['querendo', 790],
  ['poder', 840], ['posso', 835], ['pode', 830], ['podemos', 820], ['puder', 780], ['pude', 770], ['podendo', 760],
  ['ficar', 840], ['ficou', 820], ['fiquei', 810], ['fica', 815], ['ficando', 780], ['fico', 790],
  ['achar', 820], ['acho', 815], ['achou', 800], ['achei', 790], ['acha', 790], ['achando', 770],
  ['pensar', 810], ['penso', 800], ['pensou', 790], ['pensei', 780], ['pensando', 770], ['pensa', 780],
  ['mandar', 830], ['mandei', 810], ['mandou', 800], ['mandando', 780], ['manda', 790], ['mando', 780],
  ['enviar', 820], ['enviei', 800], ['enviou', 790], ['enviando', 780], ['envia', 790], ['envio', 780],
  ['receber', 800], ['recebi', 790], ['recebeu', 780], ['recebendo', 760], ['recebo', 760],
  ['chegar', 820], ['cheguei', 810], ['chegou', 805], ['chegando', 790], ['chega', 800], ['chego', 785],
  ['sair', 810], ['saiu', 800], ['saí', 790], ['saindo', 785], ['sai', 795], ['saio', 775],
  ['entrar', 790], ['entrou', 780], ['entrei', 770], ['entrando', 765], ['entra', 780], ['entro', 765],
  ['esperar', 810], ['espera', 800], ['esperei', 790], ['esperando', 785], ['espero', 815],
  ['ajudar', 820], ['ajuda', 810], ['ajudei', 790], ['ajudando', 780], ['ajudo', 785],
  ['conseguir', 810], ['consegui', 805], ['consegue', 800], ['consigo', 800], ['conseguindo', 770],
  ['tentar', 790], ['tentei', 780], ['tentando', 770], ['tenta', 780], ['tento', 775],
  ['esquecer', 800], ['esqueci', 795], ['esqueceu', 785], ['esquece', 780], ['esquecendo', 760],
  ['lembrar', 800], ['lembrei', 790], ['lembrou', 785], ['lembra', 790], ['lembro', 795],
  ['gostar', 810], ['gosto', 805], ['gostei', 800], ['gostou', 795], ['gosta', 800],
  ['amar', 790], ['amo', 785], ['ama', 775], ['amei', 770],
  ['precisar', 820], ['preciso', 815], ['precisa', 810], ['precisamos', 800], ['precisando', 785],
  ['dever', 790], ['devo', 780], ['deve', 785], ['deveria', 770],
  ['começar', 810], ['começou', 800], ['comecei', 790], ['começa', 785], ['começando', 770],
  ['terminar', 790], ['terminei', 780], ['terminou', 775], ['termina', 775], ['terminando', 765],
  ['voltar', 810], ['voltei', 800], ['voltou', 795], ['voltando', 780], ['volta', 795], ['volto', 785],
  ['ligar', 810], ['liguei', 800], ['ligou', 795], ['ligando', 780], ['liga', 795], ['ligo', 780],
  ['chamar', 800], ['chamei', 790], ['chamou', 785], ['chama', 790], ['chamando', 775],
  ['olhar', 790], ['olhei', 780], ['olhou', 775], ['olha', 785], ['olhando', 770],
  ['escutar', 790], ['escutei', 780], ['escuta', 780], ['escutando', 770],
  ['ouvir', 800], ['ouvi', 795], ['ouviu', 790], ['ouvindo', 775], ['ouve', 775],
  ['entender', 810], ['entendi', 805], ['entendeu', 800], ['entende', 795], ['entendo', 800],
  ['conhecer', 800], ['conheço', 790], ['conheci', 785], ['conhece', 790],
  ['escrever', 800], ['escrevi', 790], ['escreveu', 785], ['escrevendo', 775], ['escreve', 780],
  ['ler', 790], ['li', 780], ['leu', 775], ['lendo', 770],
  ['abrir', 790], ['abri', 780], ['abriu', 775], ['abrindo', 765], ['abre', 775],
  ['fechar', 790], ['fechei', 780], ['fechou', 775], ['fechando', 765], ['fecha', 775],
  ['trabalhar', 800], ['trabalhando', 790], ['trabalhei', 780], ['trabalhou', 775], ['trabalha', 780],
  ['comprar', 795], ['comprei', 785], ['comprou', 780], ['comprando', 770], ['compra', 780],
  ['pagar', 790], ['paguei', 780], ['pagou', 775], ['pagando', 765], ['paga', 775],
  ['comer', 790], ['comi', 780], ['comeu', 775], ['comendo', 770], ['come', 775],
  ['dormir', 795], ['dormi', 785], ['dormiu', 780], ['dormindo', 775], ['dorme', 775],
  ['acordar', 785], ['acordei', 775], ['acordou', 770], ['acordando', 760],
  ['responder', 800], ['respondi', 790], ['respondeu', 785], ['respondendo', 775], ['responde', 785],
  ['perguntar', 790], ['perguntei', 780], ['perguntou', 775], ['pergunta', 790],
  ['procurar', 790], ['procurei', 780], ['procurou', 775], ['procurando', 770], ['procura', 780],
  ['encontrar', 795], ['encontrei', 785], ['encontrou', 780], ['encontra', 780],
  ['resolver', 800], ['resolvi', 790], ['resolveu', 785], ['resolvendo', 775], ['resolve', 785],
  ['funcionar', 800], ['funciona', 805], ['funcionou', 795], ['funcionando', 790],
  ['aparecer', 790], ['aparece', 795], ['apareceu', 785], ['aparecendo', 770],
  ['apagar', 795], ['apaguei', 785], ['apagou', 780], ['apagando', 775], ['apaga', 780],
  ['buscar', 795], ['buscando', 780], ['busquei', 775], ['busca', 790],
  ['baixar', 790], ['baixei', 780], ['baixou', 775], ['baixando', 770], ['baixa', 775],
  ['salvar', 790], ['salvei', 780], ['salvou', 775], ['salvando', 770], ['salva', 780],
  ['testar', 795], ['testei', 785], ['testou', 780], ['testando', 780], ['teste', 800],
  ['usar', 805], ['usei', 790], ['usou', 785], ['usando', 785], ['usa', 795],
  ['mudar', 790], ['mudei', 780], ['mudou', 775], ['mudando', 770], ['muda', 780],
  ['deixar', 805], ['deixei', 790], ['deixou', 785], ['deixando', 775], ['deixa', 795],
  ['pegar', 800], ['peguei', 785], ['pegou', 780], ['pegando', 775], ['pega', 790],
  ['levar', 795], ['levei', 780], ['levou', 775], ['levando', 770], ['leva', 785],
  ['trazer', 790], ['trouxe', 780], ['trazendo', 770], ['traz', 780],
  ['colocar', 800], ['coloquei', 785], ['colocou', 780], ['colocando', 775], ['coloca', 785],
  ['tirar', 795], ['tirei', 780], ['tirou', 775], ['tirando', 770], ['tira', 785],

  // Conversa, saudações, dias da semana e família
  ['obrigado', 900], ['obrigada', 895], ['obrigados', 700], ['obrigadas', 700],
  ['olá', 890], ['oi', 910], ['bom', 890], ['boa', 885], ['dia', 890], ['tarde', 870],
  ['noite', 880], ['tchau', 850], ['abraço', 830], ['abraços', 810], ['beijo', 820], ['beijos', 810],
  ['favor', 860], ['por favor', 870], ['desculpa', 850], ['desculpe', 840], ['licença', 820],
  ['parabéns', 830], ['beleza', 850], ['tranquilo', 820], ['tranquila', 810], ['perfeito', 830],
  ['perfeita', 820], ['ótimo', 840], ['ótima', 835], ['maravilha', 820], ['combinado', 830],
  ['legal', 840], ['show', 820], ['valeu', 850], ['falou', 830], ['amigo', 850], ['amiga', 845],
  ['amigos', 820], ['amigas', 810], ['irmão', 830], ['irmã', 825], ['família', 840],
  ['mãe', 850], ['pai', 840], ['filho', 830], ['filha', 825], ['amor', 840], ['vida', 835],
  ['casa', 880], ['trabalho', 860], ['escola', 800], ['faculdade', 790], ['escritório', 780],
  ['cidade', 810], ['rua', 800], ['bairro', 790], ['carro', 810], ['moto', 790], ['ônibus', 780],
  ['tudo', 900], ['nada', 870], ['algo', 830], ['alguém', 850], ['ninguém', 840],
  ['coisa', 860], ['coisas', 840], ['caso', 820], ['jeito', 835], ['forma', 815],
  ['verdade', 860], ['certeza', 870], ['dúvida', 830], ['problema', 850], ['problemas', 820],
  ['solução', 820], ['resultado', 810], ['motivo', 800], ['razão', 805],
  ['tempo', 860], ['hora', 850], ['horas', 830], ['minuto', 820], ['minutos', 810],
  ['segundo', 810], ['segundos', 790], ['semana', 840], ['mês', 830], ['meses', 800], ['ano', 850], ['anos', 830],
  ['hoje', 900], ['ontem', 860], ['amanhã', 880], ['agora', 890], ['cedo', 810],
  ['segunda', 800], ['terça', 795], ['quarta', 795], ['quinta', 795], ['sexta', 805], ['sábado', 810], ['domingo', 810],
  ['sempre', 860], ['nunca', 850], ['jamais', 800], ['vezes', 810], ['vez', 840],
  ['aqui', 890], ['ali', 840], ['lá', 860], ['perto', 830], ['longe', 820], ['onde', 870],
  ['porque', 880], ['porquê', 820], ['quanto', 850], ['quanta', 830],
  ['quantos', 840], ['quantas', 830], ['quais', 830],
  ['sim', 920], ['claro', 870], ['talvez', 830], ['saudade', 820], ['saudades', 825],
  ['água', 830], ['café', 820], ['almoço', 810], ['jantar', 805], ['comida', 810],
  ['dinheiro', 825], ['conta', 815], ['banco', 805], ['pix', 815], ['endereço', 810],
  ['saúde', 815], ['médico', 800], ['hospital', 790], ['remédio', 790],
  ['brasil', 820], ['português', 825], ['pessoa', 835], ['pessoas', 830], ['gente', 860],
  ['homem', 810], ['mulher', 815], ['criança', 805], ['nome', 840], ['lugar', 820],

  // Tecnologia, mensageiro e privacidade
  ['mensagem', 880], ['mensagens', 860], ['conversa', 870], ['conversas', 850],
  ['chat', 840], ['chats', 820], ['grupo', 820],
  ['foto', 860], ['fotos', 840], ['áudio', 860], ['áudios', 840], ['vídeo', 850], ['vídeos', 830],
  ['ligação', 840], ['chamada', 840], ['telefone', 830], ['celular', 850], ['aparelho', 810],
  ['número', 840], ['código', 830], ['senha', 840], ['chave', 830], ['chaves', 810],
  ['privacidade', 860], ['segurança', 860], ['criptografia', 850], ['criptografado', 820],
  ['seguro', 840], ['segura', 835], ['anônimo', 850], ['anônima', 840], ['anonimato', 830],
  ['selo', 870], ['selochat', 850], ['contato', 860], ['contatos', 850],
  ['perfil', 840], ['ajustes', 820], ['configuração', 830], ['configurações', 830],
  ['internet', 870], ['rede', 860], ['sinal', 850], ['online', 860], ['offline', 860],
  ['servidor', 830], ['conexão', 850], ['sistema', 820], ['aplicativo', 830], ['app', 840],
  ['arquivo', 830], ['arquivos', 820], ['texto', 840], ['teclado', 850], ['corretor', 840],
  ['palavra', 840], ['palavras', 830], ['sugestão', 820], ['sugestões', 820],
  ['correção', 820], ['resposta', 830], ['notificação', 820], ['notificações', 820],
  ['alerta', 810], ['aviso', 810], ['atualização', 810], ['versão', 810], ['tela', 820],
  ['bateria', 810], ['memória', 810], ['histórico', 820], ['limpar', 815],

  // Adjetivos
  ['grande', 840], ['grandes', 810], ['pequeno', 830], ['pequena', 825],
  ['primeiro', 840], ['primeira', 835], ['último', 830], ['última', 825],
  ['próximo', 825], ['próxima', 820], ['novo', 840], ['nova', 835], ['novos', 810], ['novas', 810],
  ['velho', 800], ['velha', 795], ['certo', 840], ['certa', 835], ['errado', 830], ['errada', 825],
  ['fácil', 840], ['difícil', 835], ['rápido', 840], ['rápida', 835], ['lento', 810], ['lenta', 805],
  ['forte', 820], ['fraco', 800], ['fraca', 795], ['quente', 800], ['frio', 800], ['fria', 795],
  ['livre', 820], ['cheio', 800], ['cheia', 795], ['vazio', 800], ['vazia', 795],
  ['pronto', 840], ['pronta', 835], ['ocupado', 810], ['ocupada', 805],
  ['importante', 840], ['necessário', 820], ['necessária', 815], ['possível', 840], ['impossível', 810],
  ['diferente', 830], ['igual', 820], ['mesma', 845], ['próprio', 830], ['própria', 825],
  ['principal', 830], ['especial', 820], ['comum', 810], ['geral', 810], ['simples', 820],
  ['completo', 810], ['completa', 805], ['direto', 810], ['direta', 805],
  ['feliz', 830], ['triste', 800], ['calmo', 800], ['calma', 800], ['ansioso', 800], ['ansiosa', 800],
  ['melhor', 855], ['pior', 820], ['maior', 835], ['menor', 825], ['bonito', 820], ['bonita', 820],
  ['lindo', 815], ['linda', 815], ['ruim', 825], ['normal', 825], ['estranho', 805], ['branco', 805], ['branca', 805],

  // Advérbios e conectivos
  ['realmente', 840], ['certamente', 830], ['obviamente', 820], ['simplesmente', 820],
  ['principalmente', 830], ['geralmente', 820], ['inclusive', 820], ['felizmente', 810],
  ['infelizmente', 810], ['praticamente', 810], ['quase', 850], ['apenas', 840], ['bastante', 820],
  ['demais', 830], ['pouco', 850], ['tão', 850], ['tanto', 840], ['assim', 870],
  ['então', 880], ['logo', 840], ['enfim', 820], ['afinal', 820], ['aliás', 810], ['além', 830],
  ['porém', 820], ['contudo', 800], ['todavia', 780], ['entretanto', 800], ['portanto', 810],
  ['exatamente', 820], ['rapidamente', 805], ['normalmente', 805], ['finalmente', 805],
];

export function stripAccents(str: string): string {
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function matchCasing(suggestion: string, rawWord: string): string {
  if (!rawWord || !suggestion) return suggestion;
  const first = rawWord[0];
  const isAllUpper = rawWord.length > 1 && rawWord === rawWord.toUpperCase() && rawWord !== rawWord.toLowerCase();
  if (isAllUpper) return suggestion.toUpperCase();
  if (first === first.toUpperCase() && first !== first.toLowerCase()) {
    return suggestion.charAt(0).toUpperCase() + suggestion.slice(1);
  }
  return suggestion;
}

interface TrieNode {
  children: Map<string, TrieNode>;
  words: Map<string, number>;
}

class PrefixIndex {
  private root: TrieNode = { children: new Map(), words: new Map() };

  insert(key: string, displayWord: string, score: number) {
    let node = this.root;
    for (const char of key) {
      let child = node.children.get(char);
      if (!child) {
        child = { children: new Map(), words: new Map() };
        node.children.set(char, child);
      }
      node = child;
    }
    const prev = node.words.get(displayWord) || 0;
    if (score > prev) node.words.set(displayWord, score);
  }

  findPrefix(prefixKey: string, maxResults = 5): string[] {
    let node = this.root;
    for (const char of prefixKey) {
      const child = node.children.get(char);
      if (!child) return [];
      node = child;
    }

    const matches: { word: string; score: number }[] = [];
    const stack: TrieNode[] = [node];
    while (stack.length > 0) {
      const curr = stack.pop()!;
      for (const [w, s] of curr.words) {
        matches.push({ word: w, score: s });
      }
      for (const child of curr.children.values()) {
        stack.push(child);
      }
    }

    matches.sort((a, b) => b.score - a.score);
    return matches.slice(0, maxResults).map((m) => m.word);
  }
}

interface PrecomputedEntry {
  word: string;
  stripped: string;
  len: number;
  freq: number;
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
      } else {
        const isPhonetic =
          (c1 === 'e' && c2 === 'i') ||
          (c1 === 'i' && c2 === 'e') ||
          (c1 === 'o' && c2 === 'u') ||
          (c1 === 'u' && c2 === 'o') ||
          (c1 === 's' && c2 === 'z') ||
          (c1 === 'z' && c2 === 's') ||
          (c1 === 's' && c2 === 'c') ||
          (c1 === 'c' && c2 === 's') ||
          (c1 === 'ç' && c2 === 's') ||
          (c1 === 's' && c2 === 'ç') ||
          (c1 === 'm' && c2 === 'n') ||
          (c1 === 'n' && c2 === 'm') ||
          (c1 === 'u' && c2 === 'l' && (i === m || j === n));

        if (isPhonetic) {
          subCost = 0.35;
        } else {
          const neighbors = QWERTY_NEIGHBORS[c1];
          if (neighbors && neighbors.includes(c2)) {
            subCost = 0.45;
          }
        }
      }

      let min = Math.min(
        dp[i - 1][j] + 1.0,
        dp[i][j - 1] + 1.0,
        dp[i - 1][j - 1] + subCost
      );

      if (i > 1 && j > 1 && c1 === s2[j - 2] && s1[i - 2] === c2) {
        min = Math.min(min, dp[i - 2][j - 2] + 0.4);
      }

      dp[i][j] = min;
    }
  }

  return dp[m][n];
}

class SeloSpellEngine {
  private strippedTrie = new PrefixIndex();
  private unaccentedMap = new Map<string, { word: string; score: number }[]>();
  private wordSet = new Set<string>();
  private entries: PrecomputedEntry[] = [];
  private entryIndexByWord = new Map<string, number>();
  private learnedScores = new Map<string, number>();
  private avoidedSuggestions = new Map<string, Set<string>>();

  constructor() {
    this.init();
  }

  private init() {
    this.strippedTrie = new PrefixIndex();
    this.unaccentedMap = new Map();
    this.wordSet = new Set();
    this.entries = [];
    this.entryIndexByWord = new Map();

    const bestScores = new Map<string, number>();
    for (const [w, score] of CORE_PT_BR_WORDS) {
      const lower = w.toLowerCase();
      bestScores.set(lower, Math.max(bestScores.get(lower) || 0, score));
    }

    for (const [lower, score] of bestScores) {
      this.upsertWord(lower, score);
    }
  }

  private upsertWord(lower: string, score: number) {
    const stripped = stripAccents(lower);
    this.wordSet.add(lower);
    this.strippedTrie.insert(stripped, lower, score);

    const existingIdx = this.entryIndexByWord.get(lower);
    if (existingIdx !== undefined) {
      if (score > this.entries[existingIdx].freq) {
        this.entries[existingIdx].freq = score;
      }
    } else {
      this.entryIndexByWord.set(lower, this.entries.length);
      this.entries.push({ word: lower, stripped, len: stripped.length, freq: score });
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

    // Nunca polui o dicionário com erros óbvios ou abreviações, a menos que confirmado explicitamente
    if (!explicitConfirm) {
      if (CHAT_ABBREVIATIONS[lower] || COMMON_TYPO_FIXES[lower]) return;
      const accentCandidates = this.unaccentedMap.get(stripped);
      if (accentCandidates && accentCandidates.length > 0 && accentCandidates[0].word !== lower) {
        return;
      }
    }

    const prevLearned = this.learnedScores.get(lower);
    const baseScore = this.wordSet.has(lower) ? 880 : 790;
    const nextScore = Math.min(1080, (prevLearned ?? baseScore) + (explicitConfirm ? 90 : 45));
    this.learnedScores.set(lower, nextScore);
    this.upsertWord(lower, nextScore);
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

  analyze(text: string, cursorIndex: number): SpellCheckResult | null {
    const { word, start, end } = this.extractWordAtCursor(text, cursorIndex);
    if (!word || word.length < 2) return null;
    if (/^https?:\/\/|^\d+$|@/i.test(word)) return null;

    const lower = word.toLowerCase();
    const unaccented = stripAccents(lower);

    const avoided = this.avoidedSuggestions.get(lower);
    const filterAvoided = (list: string[]) => {
      if (!avoided || avoided.size === 0) return list;
      return list.filter((s) => !avoided.has(s.toLowerCase()));
    };

    // 1. Abreviações comuns de conversa
    const abbrevFix = CHAT_ABBREVIATIONS[lower];
    if (abbrevFix) {
      const cased = matchCasing(abbrevFix, word);
      const sugs = filterAvoided([cased, matchCasing('vocês', word)]);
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

    // 2. Erros ortográficos/fonéticos diretos
    const directFix = COMMON_TYPO_FIXES[lower];
    if (directFix && directFix.toLowerCase() !== lower) {
      const cased = matchCasing(directFix, word);
      const prefixMatches = this.strippedTrie
        .findPrefix(unaccented, 3)
        .filter((w) => w !== directFix && w !== lower)
        .map((w) => matchCasing(w, word));
      const sugs = filterAvoided([cased, ...prefixMatches]).slice(0, 3);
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

    // 3. Falta de acento exata
    const accentCandidates = this.unaccentedMap.get(unaccented);
    if (accentCandidates && accentCandidates.length > 0) {
      const topAccent = accentCandidates[0].word;
      if (topAccent !== lower) {
        const cased = matchCasing(topAccent, word);
        const alt = accentCandidates[1] ? matchCasing(accentCandidates[1].word, word) : undefined;
        const prefixCompletions = this.strippedTrie
          .findPrefix(unaccented, 4)
          .filter((w) => w !== topAccent && w !== lower)
          .map((w) => matchCasing(w, word));
        const sugs = filterAvoided([cased, ...(alt ? [alt] : []), ...prefixCompletions]).slice(0, 3);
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

    // 4. Palavra válida no dicionário -> sugere continuações úteis
    if (this.wordSet.has(lower)) {
      const prefixCompletions = filterAvoided(
        this.strippedTrie
          .findPrefix(unaccented, 4)
          .filter((w) => w !== lower)
          .map((w) => matchCasing(w, word))
      );

      return {
        rawWord: word,
        normalizedWord: lower,
        hasError: false,
        isValid: true,
        isPrefix: prefixCompletions.length > 0,
        primarySuggestion: prefixCompletions[0] || word,
        suggestions: prefixCompletions.length > 0 ? prefixCompletions.slice(0, 3) : [word],
        startIndex: start,
        endIndex: end,
      };
    }

    // 5. Prefixo (busca ignorando acentos, ex: "ot" -> "ótimo", "ob" -> "obrigado")
    const prefixMatches = filterAvoided(
      this.strippedTrie
        .findPrefix(unaccented, 4)
        .map((w) => matchCasing(w, word))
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

    // 6. Fuzzy rápido pré-computado (QWERTY + fonética)
    const bestCandidates: { word: string; score: number }[] = [];
    const wordLen = unaccented.length;
    const maxAllowedDistance = wordLen <= 4 ? 1.55 : wordLen <= 7 ? 2.2 : 2.7;

    for (let i = 0; i < this.entries.length; i++) {
      const entry = this.entries[i];
      if (Math.abs(entry.len - wordLen) > 2) continue;

      const dist = weightedDamerauDistance(unaccented, entry.stripped);
      if (dist <= maxAllowedDistance) {
        const rankingScore = (entry.freq / 1000) * 1.5 - dist * 1.25;
        bestCandidates.push({ word: entry.word, score: rankingScore });
      }
    }

    bestCandidates.sort((a, b) => b.score - a.score);
    const topSuggestions = filterAvoided(
      bestCandidates.slice(0, 4).map((c) => matchCasing(c.word, word))
    ).slice(0, 3);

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
