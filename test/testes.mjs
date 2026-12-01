// node testes.mjs
import assert from "node:assert/strict";
import { criarPortao, normalizar, CONTRATO, RAIZES } from "../src/portao.mjs";

let ok = 0;
const t = (nome, f) => { f(); ok++; console.log("ok  ", nome); };
const R = "c:/portao-teste";

t("lê nota dentro da pasta liberada", () => {
  assert.equal(criarPortao().decidir({ ferramenta: "ler_nota", caminho: `${R}/notas/ideia.md` }).permitido, true);
});
t("barras invertidas e maiúsculas do Windows funcionam", () => {
  assert.equal(criarPortao().decidir({ ferramenta: "ler_nota", caminho: "C:\\Portao-Teste\\Notas\\a.md" }).permitido, true);
});
t("bloqueia subida de diretório", () => {
  assert.equal(criarPortao().decidir({ ferramenta: "ler_nota", caminho: `${R}/notas/../../Users/x/.ssh/id_rsa` }).permitido, false);
});
t("bloqueia pasta irmã com prefixo parecido", () => {
  assert.equal(criarPortao().decidir({ ferramenta: "ler_nota", caminho: `${R}/notas-secretas/a.md` }).permitido, false);
});
t("bloqueia UNC, relativo, byte nulo e fluxo alternativo", () => {
  const p = criarPortao();
  for (const c of ["//servidor/share/a", "notas/a.md", `${R}/notas/a.md\0.txt`, `${R}/notas/a.md:stream`, `${R}/notas/a.md.`]) {
    assert.equal(p.decidir({ ferramenta: "ler_nota", caminho: c }).permitido, false, c);
  }
});
t("escrita só na pasta de rascunhos", () => {
  const p = criarPortao();
  assert.equal(p.decidir({ ferramenta: "criar_rascunho", caminho: `${R}/rascunhos/a.md` }).permitido, true);
  assert.equal(p.decidir({ ferramenta: "criar_rascunho", caminho: `${R}/notas/a.md` }).permitido, false);
});
t("nível 2 exige confirmação na tela", () => {
  const p = criarPortao();
  const pedido = { ferramenta: "git_commit", alvoGit: `${R}/projetos/app` };
  assert.equal(p.decidir(pedido).permitido, false);
  assert.equal(p.decidir(pedido, { confirmadoNaTela: "sim" }).permitido, false); // só true booleano vale
  assert.equal(p.decidir(pedido, { confirmadoNaTela: true }).permitido, true);
});
t("argumento do modelo não consegue se auto-confirmar", () => {
  const r = criarPortao().decidir({ ferramenta: "git_commit", alvoGit: `${R}/projetos/app`, confirmadoNaTela: true });
  assert.equal(r.permitido, false);
});
t("nível 3 nunca passa, nem confirmado", () => {
  const p = criarPortao();
  for (const f of ["git_push", "apagar_arquivo", "enviar_mensagem", "pagar"]) {
    assert.equal(p.decidir({ ferramenta: f }, { confirmadoNaTela: true }).permitido, false, f);
  }
});
t("ferramenta desconhecida e nomes de protótipo são negados", () => {
  const p = criarPortao();
  for (const f of ["rm", "__proto__", "constructor", "toString", ""]) assert.equal(p.decidir({ ferramenta: f }).permitido, false, f);
});
t("alvo do git que parece opção é negado", () => {
  assert.equal(criarPortao().decidir({ ferramenta: "git_status", alvoGit: "--upload-pack=calc" }).permitido, false);
});
t("limite diário de escrita e reinício no dia seguinte", () => {
  let agora = Date.parse("2026-11-29T12:00:00Z");
  const p = criarPortao({ relogio: () => agora });
  const ped = { ferramenta: "delegar_operario", caminho: `${R}/rascunhos/x` };
  for (let i = 0; i < 5; i++) assert.equal(p.decidir(ped, { confirmadoNaTela: true }).permitido, true);
  assert.equal(p.decidir(ped, { confirmadoNaTela: true }).permitido, false);
  agora += 86_400_000;
  assert.equal(p.decidir(ped, { confirmadoNaTela: true }).permitido, true);
});
t("botão de parar bloqueia tudo até retomar", () => {
  const p = criarPortao();
  p.parar();
  assert.equal(p.decidir({ ferramenta: "ler_nota", caminho: `${R}/notas/a.md` }).permitido, false);
  p.retomar();
  assert.equal(p.decidir({ ferramenta: "ler_nota", caminho: `${R}/notas/a.md` }).permitido, true);
});
t("auditoria não guarda caminho nem conteúdo", () => {
  const p = criarPortao();
  p.decidir({ ferramenta: "ler_nota", caminho: `${R}/notas/segredo-financeiro.md` });
  assert.ok(!JSON.stringify(p.auditoria).includes("segredo"));
});
t("normalizar recusa entrada que não é texto", () => {
  for (const x of [null, undefined, 5, {}, "", "x".repeat(400)]) assert.equal(normalizar(x), null);
});

// ---- revisão adversarial por um segundo modelo (29/11/2026): cada falha achada virou teste ----
t("campo ambíguo: alvoGit válido + caminho fora da raiz é negado", () => {
  const r = criarPortao().decidir({ ferramenta: "ler_nota", alvoGit: `${R}/notas/a.md`, caminho: "c:/windows/win.ini" });
  assert.equal(r.permitido, false);
});
t("segmento com ':' no meio e nomes reservados do Windows são negados", () => {
  const p = criarPortao();
  for (const c of [`${R}/notas/a:`, `${R}/notas/CON`, `${R}/notas/nul.txt`, `${R}/notas/com1`, `${R}/notas/a\tb`]) {
    assert.equal(p.decidir({ ferramenta: "ler_nota", caminho: c }).permitido, false, JSON.stringify(c));
  }
});
t("dispositivos reservados menos óbvios (CONIN$, CONOUT$, espaços antes da extensão e dígitos sobrescritos) são negados sem bloquear nomes comuns", () => {
  const p = criarPortao();
  for (const seg of ["CONIN$", "CONOUT$", "conin$.txt", "con .txt", "NUL  .log", "COM\u00b9", "LPT\u00b2", "COM\u00b3.txt"]) {
    assert.equal(p.decidir({ ferramenta: "ler_nota", caminho: `${R}/notas/${seg}` }).permitido, false, seg);
    assert.equal(p.decidir({ ferramenta: "ler_nota", caminho: `${R}/notas/${seg}/a.md` }).permitido, false, seg);
  }
  for (const okSeg of ["console.js", "context.md", "common.txt", "com0.txt", "conin.txt"]) {
    assert.equal(p.decidir({ ferramenta: "ler_nota", caminho: `${R}/notas/${okSeg}` }).permitido, true, okSeg);
  }
});
t("prototype pollution não confirma nível 2", () => {
  Object.prototype.confirmadoNaTela = true;
  try {
    assert.equal(criarPortao().decidir({ ferramenta: "git_commit", alvoGit: `${R}/projetos/a` }).permitido, false);
    assert.equal(criarPortao().decidir({ ferramenta: "git_commit", alvoGit: `${R}/projetos/a` }, {}).permitido, false);
  } finally { delete Object.prototype.confirmadoNaTela; }
});
t("nome de ferramenta que não é string e pedido inválido são negados sem lançar erro", () => {
  const p = criarPortao();
  let n = 0;
  const falso = { toString() { return n++ < 2 ? "criar_rascunho" : "outra"; } };
  for (const x of [null, undefined, 5, "texto", [], { ferramenta: falso, caminho: `${R}/rascunhos/a` }, { ferramenta: Symbol("x") }, { ferramenta: 7 }]) {
    assert.equal(p.decidir(x).permitido, false);
  }
});
t("relógio que recua ou não é número nega em vez de zerar o limite", () => {
  let agora = Date.parse("2026-11-29T12:00:00Z");
  const p = criarPortao({ relogio: () => agora });
  const ped = { ferramenta: "delegar_operario", caminho: `${R}/rascunhos/x` };
  for (let i = 0; i < 5; i++) assert.equal(p.decidir(ped, { confirmadoNaTela: true }).permitido, true);
  assert.equal(p.decidir(ped, { confirmadoNaTela: true }).permitido, false);
  agora -= 86_400_000;
  assert.equal(p.decidir(ped, { confirmadoNaTela: true }).permitido, false);
  agora = NaN;
  assert.equal(p.decidir(ped, { confirmadoNaTela: true }).permitido, false);
});
t("auditoria não guarda o nome de ferramenta desconhecida e não pode ser alterada por fora", () => {
  const p = criarPortao();
  p.decidir({ ferramenta: "SENHA_TOKEN_SECRETO" });
  assert.ok(!JSON.stringify(p.auditoria).includes("SENHA"));
  p.auditoria.length = 0; p.auditoria.push({ ok: true });
  assert.equal(p.auditoria.length, 1); // cópia nova a cada leitura, o registro interno segue intacto
});
t("resolverReal: link simbólico que aponta para fora é negado quando a camada do disco informa o caminho real", () => {
  const real = { [`${R}/notas/atalho/segredo.txt`]: "c:/users/x/.ssh/id_rsa", [`${R}/notas/ok.md`]: `${R}/notas/ok.md` };
  const p = criarPortao({ resolverReal: (c) => real[normalizar(c)] ?? null });
  assert.equal(p.decidir({ ferramenta: "ler_nota", caminho: `${R}/notas/atalho/segredo.txt` }).permitido, false);
  assert.equal(p.decidir({ ferramenta: "ler_nota", caminho: `${R}/notas/ok.md` }).permitido, true);
});
t("contrato e raízes exportados são imutáveis", () => {
  assert.throws(() => { CONTRATO.git_push.nivel = 0; }, TypeError);
  assert.throws(() => { RAIZES.leitura.push("c:/"); }, TypeError);
});

console.log(`\n${ok} testes passaram`);
