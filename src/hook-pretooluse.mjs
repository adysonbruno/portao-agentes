// Hook PreToolUse do Claude Code. Por padrao roda em modo OBSERVACAO: le o JSON do stdin, traduz para o "pedido" do
// portao.mjs, chama o portao e SO REGISTRA a decisao em hook-observacao.log (codigo 0 e nada no stdout, sempre).
// Com PORTAO_HOOK_MODO=bloquear: erro interno, entrada invalida, ferramenta nao mapeada e decisao negada terminam com
// codigo 2 (unico codigo de saida que bloqueia no Claude Code; ver docs/ACHADOS.md, T1), motivo no stderr.
// Limite conhecido: cada chamada e um processo novo, entao limite diario e "parar" do portao NAO valem aqui (estado so em memoria).
// Nao esta registrado em nenhum settings.json deste repositorio: quem usa registra, com caminho absoluto do node e do hook.
// Pastas liberadas: PORTAO_HOOK_CONFIG aponta para um JSON { "raizes": { "leitura": [...], "escrita": [...] } } (ver
// examples/hook-config.exemplo.json). Sem a variavel valem as raizes de exemplo do portao.mjs. Config ilegivel ou invalida
// vira erro_interno: codigo 2 em modo bloquear. Guarde o arquivo fora da pasta em que o agente escreve.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { criarPortao, normalizar } from "./portao.mjs";

export const VERSAO = "hook-0.2";

export class ConfigInvalida extends Error { constructor(m) { super(m); this.name = "ConfigInvalida"; } }

// Le e valida o arquivo de config. Lanca ConfigInvalida em qualquer problema; nunca devolve raizes pela metade.
export function lerRaizes(caminhoConfig) {
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(caminhoConfig, "utf8")); } catch { throw new ConfigInvalida("config ilegivel"); }
  const r = cfg && typeof cfg === "object" && !Array.isArray(cfg) ? cfg.raizes : null;
  if (!r || typeof r !== "object" || Array.isArray(r)) throw new ConfigInvalida("falta 'raizes'");
  const saida = {};
  for (const tipo of ["leitura", "escrita"]) {
    const lista = Object.hasOwn(r, tipo) ? r[tipo] : null;
    // cada raiz tem de ser caminho absoluto valido e NAO pode ser a unidade inteira ("c:/")
    if (!Array.isArray(lista) || lista.some((c) => { const n = normalizar(c); return n === null || !n.includes("/"); })) throw new ConfigInvalida(`raizes.${tipo} invalida`);
    saida[tipo] = Object.freeze(lista.map((c) => normalizar(c)));
  }
  return Object.freeze(saida);
}

// Portao do processo: com PORTAO_HOOK_CONFIG, as raizes do arquivo; sem ela, as de exemplo. Config ruim devolve um portao que lanca.
export function portaoDoAmbiente(env = process.env) {
  const cfg = env.PORTAO_HOOK_CONFIG;
  if (typeof cfg !== "string" || cfg === "") return criarPortao();
  try { return criarPortao({ raizes: lerRaizes(cfg) }); } catch { return { decidir() { throw new ConfigInvalida("config"); } }; }
}
const AQUI = path.dirname(fileURLToPath(import.meta.url));
export const LOG_PADRAO = path.join(AQUI, "hook-observacao.log");

// Mapa explicito: ferramenta do Claude Code -> { ferramenta do portao, campo do tool_input com o caminho }.
// Aproximacao: leitura = nivel 0; qualquer escrita/edicao = criar_rascunho (nivel 1, so na pasta de rascunhos).
export const MAPA = Object.freeze({
  Read:         { ferramenta: "ler_nota",       campoEntrada: "file_path" },
  Glob:         { ferramenta: "listar_pasta",   campoEntrada: "path" },
  Grep:         { ferramenta: "listar_pasta",   campoEntrada: "path" },
  Write:        { ferramenta: "criar_rascunho", campoEntrada: "file_path" },
  Edit:         { ferramenta: "criar_rascunho", campoEntrada: "file_path" },
  MultiEdit:    { ferramenta: "criar_rascunho", campoEntrada: "file_path" },
  NotebookEdit: { ferramenta: "criar_rascunho", campoEntrada: "notebook_path" },
});

const nomeLog = (n) => (typeof n === "string" && /^[A-Za-z0-9_.:\-]{1,80}$/.test(n) ? n : "<invalido>");
const hashCurto = (x) => { try { return crypto.createHash("sha256").update(JSON.stringify(x) ?? "undefined").digest("hex").slice(0, 12); } catch { return "sem-hash"; } };

export function traduzir(entrada) {
  const regra = Object.hasOwn(MAPA, entrada.tool_name) ? MAPA[entrada.tool_name] : null;
  if (!regra) return null;
  const ti = entrada.tool_input && typeof entrada.tool_input === "object" ? entrada.tool_input : {};
  let alvo = ti[regra.campoEntrada];
  // caminho relativo e resolvido com o cwd do hook; sem cwd, segue como veio (o portao nega relativo)
  if (typeof alvo === "string" && typeof entrada.cwd === "string" && alvo !== "" && !path.win32.isAbsolute(alvo)) alvo = path.win32.resolve(entrada.cwd, alvo);
  return { ferramenta: regra.ferramenta, caminho: alvo };
}

// Funcao testavel. Nunca lanca; devolve { codigo, linha, stderr }. Nao escreve no stdout.
export function processar(textoStdin, { modo = process.env.PORTAO_HOOK_MODO, logPath = LOG_PADRAO, relogio = () => new Date(), portao = criarPortao() } = {}) {
  const bloquear = modo === "bloquear";
  let linha = { t: new Date().toISOString(), versao: VERSAO, ferramenta: "<desconhecida>", decisao: "erro_interno", motivo: "erro_interno", hash: "sem-hash" };
  let deny = false;
  try {
    linha.t = relogio().toISOString();
    let entrada;
    try { entrada = JSON.parse(String(textoStdin ?? "")); } catch { entrada = undefined; }
    if (entrada === null || typeof entrada !== "object" || Array.isArray(entrada)) {
      linha = { ...linha, decisao: "entrada_invalida", motivo: String(textoStdin ?? "").trim() === "" ? "stdin vazio" : "json invalido" };
      deny = true;
    } else {
      linha.ferramenta = nomeLog(entrada.tool_name);
      linha.hash = hashCurto(entrada.tool_input);
      const pedido = traduzir(entrada);
      if (!pedido) {
        linha = { ...linha, decisao: "nao_mapeada", motivo: "ferramenta nao mapeada" };
        deny = true;
      } else {
        const r = portao.decidir(pedido); // sem opcoes: nenhuma confirmacao na tela existe aqui
        linha = { ...linha, decisao: r.permitido ? "permitido" : "negado", motivo: r.permitido ? "ok" : String(r.motivo).slice(0, 120) };
        deny = !r.permitido;
      }
    }
  } catch (e) {
    linha = { ...linha, decisao: "erro_interno", motivo: `erro_interno: ${e && e.name ? String(e.name).slice(0, 40) : "Error"}` }; // so o tipo do erro, nunca a mensagem
    deny = true;
  }
  let logOk = true;
  try { fs.appendFileSync(logPath, JSON.stringify(linha) + "\n", "utf8"); } catch { logOk = false; }
  const falhou = !logOk || linha.decisao === "erro_interno";
  const codigo = bloquear && (deny || falhou) ? 2 : 0;
  return { codigo, linha, stderr: codigo === 2 ? `portao-hook: bloqueado (${linha.decisao}: ${linha.motivo})` : "" };
}

function lerStdin() { try { return fs.readFileSync(0, "utf8"); } catch { return ""; } }

function principal() {
  let codigo = 0;
  try {
    const r = processar(lerStdin(), { portao: portaoDoAmbiente() });
    if (r.stderr) process.stderr.write(r.stderr + "\n");
    codigo = r.codigo;
  } catch {
    codigo = process.env.PORTAO_HOOK_MODO === "bloquear" ? 2 : 0;
  }
  process.exit(codigo);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) principal();
