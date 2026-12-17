import test from "node:test";
import assert from "node:assert/strict";
import {
  translate,
  translateError,
  isLocale,
} from "../packages/ui/src/lib/i18n.js";
import { portuguese } from "../packages/ui/src/lib/pt-PT.js";

test("European Portuguese terminology and formatting copy preserve placeholders", () => {
  assert.equal(translate("pt-PT", "Archive"), "Lixo");
  assert.equal(translate("pt-PT", "Password"), "Palavra-passe");
  assert.equal(translate("pt-PT", "Username"), "Nome de utilizador");
  assert.equal(translate("en-GB", "Archive"), "Archive");
  assert.equal(isLocale("pt-BR"), false);
  for (const [english, portugueseCopy] of Object.entries(portuguese)) {
    assert.ok(portugueseCopy.trim(), english);
    assert.deepEqual(
      [...english.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(),
      [...portugueseCopy.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(),
      english,
    );
  }
});

test("Translation interpolates opaque data as text and leaves unknown content unchanged", () => {
  const filename = "<script>Archive</script>.jpg";
  assert.equal(
    translate("pt-PT", "Preview {v0}", { v0: filename }),
    "Pré-visualizar " + filename,
  );
  assert.equal(
    translate("pt-PT", "Archive - Race Weekend.jpg"),
    "Archive - Race Weekend.jpg",
  );
  assert.equal(translate("pt-PT", "  Password "), "  Palavra-passe ");
  assert.equal(
    translate(
      "pt-PT",
      "Collection created, but 3 assets could not be added. Choose the existing collection to retry.",
    ),
    "Coleção criada, mas não foi possível adicionar 3 conteúdos. Escolha a coleção existente para tentar novamente.",
  );
});

test("Portuguese errors retain generic authentication responses and safe failure guidance", () => {
  assert.equal(
    translateError("pt-PT", "Sign-in details are incorrect"),
    "O nome de utilizador ou a palavra-passe estão incorretos",
  );
  assert.match(
    translateError("pt-PT", "Rate limit exceeded, retry in 30 seconds"),
    /demasiadas tentativas/,
  );
  assert.match(
    translateError("pt-PT", "Unrecognized upstream error"),
    /Não foi possível/,
  );
  assert.equal(
    translateError("en-GB", "Unrecognized upstream error"),
    "Unrecognized upstream error",
  );
});
