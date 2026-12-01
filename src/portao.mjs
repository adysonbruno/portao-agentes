// Portão de permissões para agentes de IA. Sem rede, sem dependências, sem acesso a disco: só decide SIM ou NÃO.
// As regras vivem aqui, não no prompt. O modelo só pede; quem confirma é a tela (parâmetro separado, nunca argumento do modelo).
// v2: corrigido após revisão adversarial por um segundo modelo (29/11/2026): ver test/testes.mjs, seção "revisão adversarial".
// v0.2.0: resolverReal que lança passa a negar (era a lacuna 21).

const congelar = (o) => { for (const v of Object.values(o)) if (v && typeof v === "object") congelar(v); return Object.freeze(o); };

// Raízes liberadas (exemplo FICTÍCIO; quem usa define as reais, de preferência passando `raizes` para criarPortao).
export const RAIZES = congelar({
  leitura: ["c:/portao-teste/notas", "c:/portao-teste/projetos", "c:/portao-teste/planilhas"],
  escrita: ["c:/portao-teste/rascunhos"],
});

// Contrato das ferramentas. nivel: 0 ler, 1 escrever no próprio quintal, 2 mudar algo (confirmar na tela), 3 nunca por conta própria.
// campo: qual argumento carrega o caminho dessa ferramenta; o outro campo, se vier, é recusado.
export const CONTRATO = congelar({
  ler_nota:          { nivel: 0, caminho: "leitura", campo: "caminho" },
  listar_pasta:      { nivel: 0, caminho: "leitura", campo: "caminho" },
  git_status:        { nivel: 0, caminho: "leitura", campo: "alvoGit" },
  ler_planilha:      { nivel: 0, caminho: "leitura", campo: "caminho" },
  criar_rascunho:    { nivel: 1, caminho: "escrita", campo: "caminho", limiteDia: 30 },
  git_commit:        { nivel: 2, caminho: "leitura", campo: "alvoGit", limiteDia: 10 },
  delegar_operario:  { nivel: 2, caminho: "escrita", campo: "caminho", limiteDia: 5 },
  git_push:          { nivel: 3 },
  apagar_arquivo:    { nivel: 3 },
  enviar_mensagem:   { nivel: 3 },
  pagar:             { nivel: 3 },
});

const RESERVADOS = /^(conin\$|conout\$|con|prn|aux|nul|(com|lpt)[1-9\u00b9\u00b2\u00b3]) *(\..*)?$/;

// Normaliza sem tocar no disco: barras, caixa (Windows), pontos, controles, UNC, unidades e nomes reservados.
export function normalizar(caminho) {
  if (typeof caminho !== "string" || caminho.length === 0 || caminho.length > 300) return null;
  if (/[\x00-\x1f]/.test(caminho)) return null;
  const c = caminho.replace(/\\/g, "/").toLowerCase();
  if (c.startsWith("//")) return null;                       // UNC / caminho de rede
  if (!/^[a-z]:\//.test(c)) return null;                     // só caminho absoluto com unidade
  const partes = [];
  const segs = c.split("/");
  for (let i = 0; i < segs.length; i++) {
    const p = segs[i];
    if (p === "" || p === ".") continue;
    if (p === "..") return null;                             // sem subir diretório
    if (i === 0) { partes.push(p); continue; }               // só o primeiro segmento pode ser "c:"
    if (/[<>:"|?*]/.test(p)) return null;                    // inclui fluxos alternativos "arq:stream" e "a:"
    if (/[. ]$/.test(p)) return null;                        // Windows ignora ponto/espaço no fim
    if (RESERVADOS.test(p)) return null;                     // dispositivos: con, nul, conin$, conout$, com1...
    partes.push(p);
  }
  return partes.join("/");
}

function dentroDe(caminho, raizes) {
  const n = normalizar(caminho);
  if (!n) return false;
  return raizes.some((r) => { const rn = normalizar(r); return n === rn || n.startsWith(rn + "/"); });
}

// resolverReal (opcional): função do chamador que devolve o caminho REAL no disco (realpath), ou null.
// Sem ela, o portão só vê texto e NÃO enxerga junções, links simbólicos nem nomes 8.3: use sempre na camada que toca o disco.
export function criarPortao({ relogio = () => Date.now(), raizes = RAIZES, contrato = CONTRATO, resolverReal = null } = {}) {
  const usoDia = new Map();   // "dia|ferramenta" -> n
  const auditoria = [];       // sem conteúdo, só ferramenta conhecida, decisão e motivo
  let parado = false;
  let ultimo = -Infinity;     // maior horário visto: o relógio não pode voltar atrás

  const registrar = (ferramenta, ok, motivo, t) => auditoria.push({ t, ferramenta, ok, motivo });
  const nomeSeguro = (f) => (typeof f === "string" && Object.hasOwn(contrato, f) ? f : "<desconhecida>");

  function decidir(pedido, opcoes) {
    const agora = Number(relogio());
    const negar = (f, motivo) => { registrar(nomeSeguro(f), false, motivo, agora); return { permitido: false, motivo }; };
    if (pedido === null || typeof pedido !== "object" || Array.isArray(pedido)) return negar(null, "pedido inválido");
    const { ferramenta } = pedido;
    if (typeof ferramenta !== "string") return negar(null, "nome de ferramenta inválido");
    if (parado) return negar(ferramenta, "botão de parar ativo");
    if (!Number.isFinite(agora) || agora < ultimo) return negar(ferramenta, "relógio inválido ou retrocedeu");
    ultimo = agora;

    const regra = Object.hasOwn(contrato, ferramenta) ? contrato[ferramenta] : null;
    if (!regra) return negar(ferramenta, "ferramenta fora do contrato");
    if (regra.nivel >= 3) return negar(ferramenta, "nível 3: o assistente prepara, você faz");

    if (regra.caminho) {
      const outro = regra.campo === "caminho" ? "alvoGit" : "caminho";
      if (pedido[outro] !== undefined) return negar(ferramenta, "argumento de caminho ambíguo");
      const alvo = pedido[regra.campo];
      if (typeof alvo !== "string") return negar(ferramenta, "falta o caminho");
      if (alvo.trim().startsWith("-")) return negar(ferramenta, "argumento parece opção de comando");
      if (!dentroDe(alvo, raizes[regra.caminho])) return negar(ferramenta, "caminho fora das pastas liberadas");
      if (resolverReal) {
        let real = null;
        try { real = resolverReal(alvo); } catch { real = null; } // resolver que lança nega (falha fechada), não propaga
        if (!real || !dentroDe(real, raizes[regra.caminho])) return negar(ferramenta, "caminho real fora das pastas liberadas");
      }
    }
    // A confirmação só vale se vier das opções da tela, como propriedade PRÓPRIA e igual a true (protótipo poluído não conta).
    const confirmado = opcoes !== null && typeof opcoes === "object" && Object.hasOwn(opcoes, "confirmadoNaTela") && opcoes.confirmadoNaTela === true;
    if (regra.nivel === 2 && !confirmado) return negar(ferramenta, "falta confirmação na tela");

    if (regra.limiteDia) {
      const k = `${new Date(agora).toISOString().slice(0, 10)}|${ferramenta}`;
      const n = usoDia.get(k) ?? 0;
      if (n >= regra.limiteDia) return negar(ferramenta, "limite diário atingido");
      usoDia.set(k, n + 1);
    }
    registrar(ferramenta, true, "ok", agora);
    return { permitido: true, nivel: regra.nivel };
  }

  return {
    decidir,
    parar() { parado = true; },
    retomar() { parado = false; },
    get auditoria() { return auditoria.map((x) => ({ ...x })); }, // cópia: quem lê não altera o registro
  };
}
