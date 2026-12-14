# Selo — Mensagens Privadas com Criptografia de Ponta a Ponta

O **Selo** é um aplicativo de mensagens privadas, chamadas de voz e compartilhamento de arquivos com criptografia de ponta a ponta (E2EE), zero coleta de dados e suporte offline (PWA).

## 🛡️ Principais Recursos
- **Criptografia Forte:** ECDH P-256 + Double Ratchet (Signal Protocol) + AES-256-GCM.
- **Zero Cadastro:** Não exige telefone, e-mail nem login em nuvem.
- **Remetente Oculto (Sealed Sender):** O servidor relê não sabe quem enviou a mensagem nem o conteúdo.
- **Chamadas de Voz Cifradas:** Voz criptografada P2P via WebRTC com fallback para relê criptografado.
- **Camuflagem de Voz Local:** Altera o timbre da sua voz antes da criptografia.
- **Fotos e Áudios de Visualização Única (1x):** Autodestruição após a primeira abertura.
- **Foto Selada (Esteganografia PNG):** Esconde mensagens cifradas invisivelmente dentro de imagens PNG.
- **Cofre Blindado (.selo):** Backup completo offline protegido por senha (AES-256-GCM + PBKDF2).
- **Push Cego (Zero-Knowledge):** Avisos genéricos em segundo plano sem expor remetente ou mensagem.

## 🚀 Como Executar Localmente

### Pré-requisitos
- Node.js 18+ ou Bun

### Instalação
```bash
npm install
```

### Rodar em Desenvolvimento
```bash
npm run dev
```
O aplicativo estará disponível em: `http://localhost:3000`

### Build para Produção
```bash
npm run build
npm start
```
