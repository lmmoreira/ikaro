#!/usr/bin/env bash
# scripts/english-names-check.sh <base-ref>
# Everything in code is English: identifiers, file and folder names, route segments and URLs,
# i18n key names and test ids. Portuguese (or any locale) lives only in the values of
# packages/i18n/locales/** and in localized content data.
#
# Reads what the branch ADDED against <base-ref> (default main), so names that already exist are
# never flagged, and prints one `path: <kind> "<name>" has the Portuguese word "<word>"` line per hit
# (nothing when clean). Always exits 0: scripts/pre-pr.sh counts the lines.
#
# What it reads: new or renamed paths under apps/ and packages/; the key names (never the values)
# of added i18n locale lines; `data-testid` / `testId` values; and the names an added line exports.
# Strings, comments and test copy are not read: a spec or a UI text is legitimately Portuguese.
#
# The word list is closed on purpose: Portuguese words that are not English and short enough to be
# hit by accident are left out. Add a word when a real case slips through (M26-S33: entrar, conta,
# criada, termos, privacidade shipped as routes and i18n keys).

set -uo pipefail
base="${1:-main}"
cd "$(git rev-parse --show-toplevel)"

scope=(apps packages ':!packages/i18n/locales' ':!packages/hotsite-templates/copy')

words='conta contas criada criado entrar sair termos privacidade verificada verificado cliente clientes agendar agendamento agendamentos servico servicos minha meus senha usuario usuarios empresa negocio falar reenviar painel equipe pagamento cobranca cobrancas plano planos dados nome endereco telefone cadastro cadastrar voltar proximo anterior salvar excluir editar confirmar enviar aceitar recusar pedido vencimento referencia situacao historico teste gratis sucesso erro aviso ajuda suporte'

# The paths a branch adds or renames, then the added lines, as `path<TAB>text`.
paths=$(git diff "$base"...HEAD --name-only --diff-filter=AR -- "${scope[@]}" 2>/dev/null || true)
locale_keys=$(git diff "$base"...HEAD -U0 --no-color -- packages/i18n/locales 2>/dev/null || true)
added_lines=$(git diff "$base"...HEAD -U0 --no-color -- "${scope[@]}" 2>/dev/null || true)

{
  while IFS= read -r p; do
    [ -n "$p" ] && printf '%s\tpath\t%s\n' "$p" "$p"
  done <<< "$paths"
  printf '%s\n' "$locale_keys" | awk '
    /^\+\+\+ b\// { file = substr($0, 7); next }
    /^\+[^+]/ && file ~ /\.json$/ {
      if (match($0, /^\+[ \t]*"[^"]+"[ \t]*:/)) {
        key = substr($0, RSTART, RLENGTH)
        sub(/^\+[ \t]*"/, "", key); sub(/"[ \t]*:$/, "", key)
        printf "%s\ti18n key\t%s\n", file, key
      }
    }'
  printf '%s\n' "$added_lines" | awk '
    /^\+\+\+ b\// { file = substr($0, 7); next }
    /^\+[^+]/ && file ~ /\.(ts|tsx)$/ {
      line = substr($0, 2)
      rest = line
      while (match(rest, /(data-testid|testId)(=|: ?)["'\'']([A-Za-z0-9_.:-]+)["'\'']/)) {
        hit = substr(rest, RSTART, RLENGTH)
        sub(/^(data-testid|testId)(=|: ?)["'\'']/, "", hit); sub(/["'\'']$/, "", hit)
        printf "%s\ttest id\t%s\n", file, hit
        rest = substr(rest, RSTART + RLENGTH)
      }
      if (match(line, /^[ \t]*export (default )?(async )?(abstract )?(const|function|class|interface|type|enum) [A-Za-z0-9_]+/)) {
        decl = substr(line, RSTART, RLENGTH)
        n = split(decl, parts, " ")
        printf "%s\texported name\t%s\n", file, parts[n]
      }
    }'
} | awk -F'\t' -v words="$words" '
  BEGIN { n = split(words, list, " "); for (i = 1; i <= n; i++) pt[list[i]] = 1 }
  # Lower-case word tokens of a name: camelCase and every non-alphanumeric run split it.
  function tokens(name,   out, i, c, prev, token, count) {
    token = ""; count = 0
    for (i = 1; i <= length(name); i++) {
      c = substr(name, i, 1)
      if (c ~ /[A-Za-z0-9]/) {
        if (c ~ /[A-Z]/ && prev ~ /[a-z0-9]/ && token != "") { out[++count] = tolower(token); token = "" }
        token = token c
      } else if (token != "") { out[++count] = tolower(token); token = "" }
      prev = c
    }
    if (token != "") out[++count] = tolower(token)
    for (i = 1; i <= count; i++) found[i] = out[i]
    return count
  }
  {
    count = tokens($3)
    for (i = 1; i <= count; i++) {
      if (found[i] in pt) {
        printf "%s: %s \"%s\" has the Portuguese word \"%s\"\n", $1, $2, $3, found[i]
        break
      }
    }
  }'
