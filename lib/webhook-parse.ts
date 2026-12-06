/**
 * Normalizacao defensiva do payload do webhook da uazapi (evento `messages`).
 *
 * O formato foi conferido contra o OpenAPI oficial da uazapiGO v2.1.1
 * (https://docs.uazapi.com/openapi-bundled.json, schemas `WebhookEvent` e `Message`):
 * o envelope e { event, instance, data } e a mensagem traz `id`, `chatid`, `sender`,
 * `isGroup`, `fromMe`, `text`, `wasSentByApi`, `sender_pn` e `sender_lid`, alem de
 * `messageType` e `reaction` - os dois campos que identificam uma reacao com emoji.
 *
 * Ainda assim tratamos tudo como desconhecido: aceitamos o objeto de mensagem tanto
 * dentro de `data` quanto na raiz, e aceitamos aliases em camelCase, porque o campo
 * `data` e documentado como um map livre que varia por evento.
 */

export type SenderSource = "sender_pn" | "sender" | "participant" | "sender_lid";

export type ParsedWebhookMessage = {
  /** Nome do evento, quando presente no envelope (`messages`, `messages_update`, ...). */
  event: string | null;
  /** JID do grupo, ex: 120363...@g.us */
  groupJid: string | null;
  /** Somente digitos, ex: 5521987654321 */
  senderNumber: string | null;
  /** JID cru de onde o numero foi extraido. */
  senderJid: string | null;
  /**
   * `sender_pn` cru: o JID de telefone que a uazapi resolveu para o remetente.
   *
   * O schema oficial o descreve como "JID PN resolvido do remetente (quando
   * disponivel)" - ou seja, e opcional. E o UNICO campo que garante telefone real:
   * `sender` pode trazer um LID cru com dominio `s.whatsapp.net`, indistinguivel de
   * um telefone sem olhar a contagem de digitos (que nao e criterio confiavel).
   */
  senderPn: string | null;
  /** De qual campo o numero veio - util para diagnosticar casos @lid. */
  senderSource: SenderSource | null;
  /**
   * true quando o remetente veio explicitamente como `@lid` (identidade oculta).
   *
   * Serve de diagnostico no log, e nao de protecao: um LID tambem chega com dominio
   * `s.whatsapp.net`, e ai este campo fica false. Quem autoriza a moderacao e a
   * presenca de `senderPn` - ver `recusarModeracao`.
   */
  isLidOnly: boolean;
  /** ID interno da mensagem (formato `r` + 7 hex). Aceito pelo POST /message/delete. */
  internalId: string | null;
  /** `messageType` do schema oficial: "conversation", "imageMessage", "reaction", ... */
  messageType: string | null;
  /**
   * So vem preenchido em evento de reacao: contem o ID da mensagem que foi reagida
   * (nao o ID de uma mensagem apagavel).
   */
  reaction: string | null;
  /**
   * true quando o evento e alguem reagindo com emoji, e nao uma postagem.
   * Reacao e engajamento normal: nunca pode disparar moderacao.
   */
  isReaction: boolean;
  /**
   * true quando o WhatsApp nao conseguiu decifrar o conteudo (`[Undecryptable]`).
   *
   * Nao ha evidencia de que isso seja um post real: nos dois casos vistos em
   * producao nao havia mensagem nenhuma visivel no grupo, o que aponta para
   * mensagem de protocolo (sincronizacao de chave entre dispositivos) que o
   * Baileys, por baixo da uazapi, entrega no webhook como se fosse mensagem.
   */
  isUndecryptable: boolean;
  /** true so quando `messageType` identifica uma mensagem de texto comum. */
  isTexto: boolean;
  isGroup: boolean;
  fromMe: boolean;
  /** Mensagem originada da propria API - ignorar para nao criar loop. */
  wasSentByApi: boolean;
  text: string | null;
  senderName: string | null;
};

type Dict = Record<string, unknown>;

function isDict(value: unknown): value is Dict {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Primeiro valor string nao vazio entre as chaves informadas. */
function pickString(source: Dict, keys: string[]): string | null {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
    if (typeof value === "number") return String(value);
  }
  return null;
}

/** Aceita boolean, "true"/"false" e 0/1, porque o payload passa por JSON generico. */
function pickBool(source: Dict, keys: string[]): boolean {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "boolean") return value;
    if (typeof value === "number") return value !== 0;
    if (typeof value === "string") {
      const normalized = value.trim().toLowerCase();
      if (normalized === "true" || normalized === "1") return true;
      if (normalized === "false" || normalized === "0") return false;
    }
  }
  return false;
}

/** Dominio do JID (`s.whatsapp.net`, `lid`, `g.us`), em minusculas. */
export function jidDomain(jid: string | null): string | null {
  if (!jid) return null;
  const at = jid.indexOf("@");
  if (at === -1) return null;
  return jid.slice(at + 1).toLowerCase();
}

/**
 * Extrai so os digitos de um JID.
 * Remove tudo depois de `@` (dominio) e depois de `:` (sufixo de device, ex: `:12`).
 */
export function jidToDigits(jid: string | null | undefined): string | null {
  if (!jid) return null;
  let value = String(jid);
  const at = value.indexOf("@");
  if (at !== -1) value = value.slice(0, at);
  const colon = value.indexOf(":");
  if (colon !== -1) value = value.slice(0, colon);
  const digits = value.replace(/\D/g, "");
  return digits === "" ? null : digits;
}

/** Desembrulha o objeto de mensagem: `body.data` quando existir, senao o proprio body. */
function unwrap(body: unknown): { envelope: Dict; data: Dict } {
  const envelope = isDict(body) ? body : {};
  const inner = envelope.data ?? envelope.message ?? envelope.Data;
  return { envelope, data: isDict(inner) ? inner : envelope };
}

/**
 * Resolve o remetente preferindo sempre um telefone real.
 *
 * Ordem: `sender_pn` (JID PN ja resolvido pela uazapi) > `sender`/`participant` quando
 * o dominio NAO for `lid` > `sender_lid` (ultimo recurso, marcado como isLidOnly).
 */
function resolveSender(data: Dict): Pick<
  ParsedWebhookMessage,
  "senderNumber" | "senderJid" | "senderSource" | "senderPn" | "isLidOnly"
> {
  const senderPn = pickString(data, ["sender_pn", "senderPn"]);
  if (senderPn) {
    return {
      senderNumber: jidToDigits(senderPn),
      senderJid: senderPn,
      senderSource: "sender_pn",
      senderPn,
      isLidOnly: false,
    };
  }

  const candidates: Array<{ source: SenderSource; jid: string | null }> = [
    { source: "sender", jid: pickString(data, ["sender", "chatid_sender"]) },
    { source: "participant", jid: pickString(data, ["participant", "participantJid"]) },
  ];

  for (const candidate of candidates) {
    if (!candidate.jid) continue;
    if (jidDomain(candidate.jid) === "lid") continue; // LID nao e telefone
    return {
      senderNumber: jidToDigits(candidate.jid),
      senderJid: candidate.jid,
      senderSource: candidate.source,
      senderPn: null,
      isLidOnly: false,
    };
  }

  // Nenhum telefone: sobrou LID (de sender_lid ou de um sender @lid).
  const lid =
    pickString(data, ["sender_lid", "senderLid"]) ??
    candidates.find((c) => c.jid && jidDomain(c.jid) === "lid")?.jid ??
    null;

  if (lid) {
    return {
      senderNumber: jidToDigits(lid),
      senderJid: lid,
      senderSource: "sender_lid",
      senderPn: null,
      isLidOnly: true,
    };
  }

  return {
    senderNumber: null,
    senderJid: null,
    senderSource: null,
    senderPn: null,
    isLidOnly: false,
  };
}

/**
 * Marca que a uazapi coloca no texto quando o WhatsApp nao decifrou o conteudo.
 * Formato visto em producao: `[Undecryptable] [text] Nao foi possivel descriptografar...`
 * - o segundo colchete e o proprio `messageType`, entao o tipo NAO denuncia o caso.
 */
const MARCA_UNDECRYPTABLE = "[undecryptable]";

/**
 * `messageType` que identifica mensagem de texto comum.
 *
 * O schema oficial declara `messageType` como string livre, sem enum; os exemplos da
 * propria doc usam nomes curtos e minusculos (`text`, `reaction`, `PinInChatMessage`).
 * Os aliases do Baileys entram como rede de seguranca caso a instancia entregue o
 * nome cru. Qualquer tipo fora desta lista - inclusive nenhum - nao autoriza moderar.
 */
const TIPOS_TEXTO = new Set(["text", "conversation", "extendedtextmessage"]);

function pareceUndecryptable(
  text: string | null,
  messageType: string | null,
  status: string | null,
): boolean {
  return [text, messageType, status].some((campo) =>
    campo?.toLowerCase().includes(MARCA_UNDECRYPTABLE),
  );
}

export function parseWebhookBody(body: unknown): ParsedWebhookMessage {
  const { envelope, data } = unwrap(body);

  const groupJidRaw = pickString(data, ["chatid", "chatId", "chat_id", "remoteJid", "from"]);
  const groupJid = groupJidRaw ? groupJidRaw.trim() : null;

  const messageType = pickString(data, ["messageType", "messagetype", "message_type"]);
  // `pickString` ja descarta string vazia, entao nao-nulo aqui significa preenchido.
  const reaction = pickString(data, ["reaction"]);
  const text = pickString(data, ["text", "body", "caption", "conversation"]);
  const status = pickString(data, ["status"]);

  // `isGroup` pode nao vir; nesse caso o dominio @g.us decide.
  const isGroup =
    pickBool(data, ["isGroup", "isgroup", "is_group"]) ||
    (groupJid?.toLowerCase().endsWith("@g.us") ?? false);

  return {
    event: pickString(envelope, ["event", "EventType", "eventType", "type"]),
    groupJid,
    ...resolveSender(data),
    internalId: pickString(data, ["id", "messageid", "messageId"]),
    messageType,
    reaction,
    // Basta um dos dois: `messageType` e o campo documentado, mas `reaction` (o ID da
    // mensagem reagida) so aparece em reacao, entao serve de rede de seguranca caso a
    // instancia mande outro rotulo de tipo.
    isReaction: messageType?.toLowerCase() === "reaction" || reaction !== null,
    isUndecryptable: pareceUndecryptable(text, messageType, status),
    isTexto: messageType !== null && TIPOS_TEXTO.has(messageType.toLowerCase()),
    isGroup,
    fromMe: pickBool(data, ["fromMe", "fromme", "from_me"]),
    wasSentByApi: pickBool(data, ["wasSentByApi", "wassentbyapi"]),
    text,
    senderName: pickString(data, ["senderName", "pushName", "notifyName"]),
  };
}

export type MotivoRecusa = "reacao" | "undecryptable" | "tipo_nao_textual" | "sem_telefone_real";

export type RecusaModeracao = {
  motivo: MotivoRecusa;
  /**
   * false = ruido rotineiro e esperado (reacao), que nao merece uma linha no log.
   * true = vale registrar: e um evento que o sistema decidiu NAO moderar e que o
   * painel precisa mostrar, seja para auditoria, seja para ajustar esta lista.
   */
  registrar: boolean;
  /** Texto para a coluna `detalhe` do log, ja com os campos de diagnostico. */
  detalhe: string;
};

/**
 * Porta unica da moderacao: devolve `null` quando o evento tem o perfil que autoriza
 * apagar/remover, ou a recusa explicando o que faltou.
 *
 * A condicao e POSITIVA de proposito. Tentar listar cada tipo de ruido conforme ele
 * aparece (reacao, undecryptable, edicao, enquete, figurinha...) e uma corrida que se
 * perde: cada tipo novo vira um incidente antes de virar filtro. Entao so passa o que
 * for reconhecidamente uma mensagem de texto comum, de um usuario real, com telefone
 * real identificado. Tudo o mais e ignorado por padrao, inclusive o que ainda nao
 * apareceu em producao.
 *
 * O custo aceito e o falso negativo: uma foto ou um audio de numero nao autorizado
 * passa sem moderacao. O falso positivo - remover quem nao devia - nao e aceitavel,
 * e ja aconteceu duas vezes por confiar em campo que nao garante telefone.
 */
export function recusarModeracao(msg: ParsedWebhookMessage): RecusaModeracao | null {
  const diagnostico =
    `messageType=${msg.messageType ?? "(ausente)"}, senderSource=${msg.senderSource ?? "(nenhum)"}, ` +
    `senderJid=${msg.senderJid ?? "(nenhum)"}`;

  if (msg.isReaction) {
    return {
      motivo: "reacao",
      registrar: false,
      detalhe: `reacao com emoji nao e postagem (${diagnostico})`,
    };
  }

  /*
   * Antes da checagem de remetente, e independente dela: quando o conteudo nao foi
   * decifrado nao existe post do qual falar, entao nem o numero importa. Nos dois
   * casos de producao nao havia mensagem visivel no grupo - um deles teve o delete
   * falhado por timeout, e mesmo assim nada apareceu la.
   */
  if (msg.isUndecryptable) {
    return {
      motivo: "undecryptable",
      registrar: true,
      detalhe:
        "conteudo nao decifrado pelo WhatsApp ([Undecryptable]): sem evidencia de post real " +
        `de usuario, provavelmente mensagem de protocolo. Nada foi apagado nem removido (${diagnostico})`,
    };
  }

  if (!msg.isTexto || !msg.text) {
    return {
      motivo: "tipo_nao_textual",
      registrar: true,
      detalhe:
        "evento nao identificado como mensagem de texto comum; so texto autoriza " +
        `moderacao. Nada foi apagado nem removido (${diagnostico})`,
    };
  }

  /*
   * Segunda camada, para o que decodifica normalmente mas nao traz telefone: `sender`
   * pode vir com um LID cru (14-15 digitos) sob dominio `s.whatsapp.net`, e ai nada no
   * JID denuncia que aquilo nao e telefone. Contar digitos nao e criterio confiavel.
   * So `sender_pn` garante telefone real - sem ele, nao da para consultar a lista de
   * permitidos nem para remover a pessoa certa.
   */
  if (!msg.senderPn) {
    return {
      motivo: "sem_telefone_real",
      registrar: true,
      detalhe:
        "payload sem `sender_pn` (telefone real resolvido); sem ele nao da para checar a " +
        `lista de permitidos${msg.isLidOnly ? " - remetente veio como @lid" : ""}. ` +
        `Nada foi apagado nem removido (${diagnostico})`,
    };
  }

  return null;
}
