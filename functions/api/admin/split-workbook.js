import { PDFDocument } from "pdf-lib";
import { getCurrentUser, json } from "../seller/_auth.js";

const SOURCE_PRODUCT_ID = "b1010fb5-2ab2-444d-a48c-a7355d3b6315";
const SELLER_ID = "af927c5b-23f0-4a69-ac51-46e74b9559e7";
const SOURCE_KEY = "products/" + SELLER_ID + "/" + SOURCE_PRODUCT_ID + ".pdf";
const PAGE_PRICE_CENTS = 99;
const PAGE_TITLE_PREFIX = "Angļu alfabēts — darba lapa ";

export async function onRequest({ request, env }) {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  try {
    const auth = await getCurrentUser(request, env);
    if (auth.error) return auth.error;
    const user = await env.DB.prepare("SELECT role FROM user WHERE id = ?").bind(auth.user.id).first();
    if (user?.role !== "admin") return json({ error: "Administratora piekļuve nepieciešama." }, 403);
    if (!env.DB || !env.PRODUCTS_BUCKET) return json({ error: "PDF glabātuve nav konfigurēta." }, 503);

    const existing = await env.DB.prepare(
      "SELECT p.id, t.title, t.pdf_object_key FROM products p INNER JOIN product_translations t ON t.product_id=p.id WHERE p.seller_user_id=? AND t.language='lv' AND (t.title LIKE ? OR t.title IN ('Angļu alfabēts — 3 lapu komplekts','Angļu alfabēts — 6 lapu komplekts'))"
    ).bind(SELLER_ID, PAGE_TITLE_PREFIX + "%").all();
    const existingRows = existing.results || [];
    const sheetCount = existingRows.filter(row => row.title.startsWith(PAGE_TITLE_PREFIX)).length;
    const bundleCount = existingRows.length - sheetCount;
    if (sheetCount === 26 && bundleCount === 2) {
      return json({ created: 0, total: 28, alreadyCreated: true });
    }

    for (const row of existingRows) {
      if (row.pdf_object_key) await env.PRODUCTS_BUCKET.delete(row.pdf_object_key);
      await env.DB.prepare("DELETE FROM product_translations WHERE product_id=?").bind(row.id).run();
      await env.DB.prepare("DELETE FROM products WHERE id=?").bind(row.id).run();
    }

    const sourceObject = await env.PRODUCTS_BUCKET.get(SOURCE_KEY);
    if (!sourceObject) return json({ error: "Pilnās burtnīcas PDF nav atrasts." }, 404);
    const sourceBytes = await sourceObject.arrayBuffer();
    const sourcePdf = await PDFDocument.load(sourceBytes);
    const pageCount = sourcePdf.getPageCount();
    if (pageCount !== 26) return json({ error: "Pārbaudei paredzētas 26 lapas, bet PDF satur " + pageCount + "." }, 409);

    const statements = [];
    const uploadedKeys = [];
    try {
      for (let index = 0; index < pageCount; index++) {
        const productId = crypto.randomUUID();
        const translationId = crypto.randomUUID();
        const pagePdf = await PDFDocument.create();
        const [copiedPage] = await pagePdf.copyPages(sourcePdf, [index]);
        pagePdf.addPage(copiedPage);
        const pageBytes = await pagePdf.save();
        const objectKey = "products/" + SELLER_ID + "/worksheets/" + productId + ".pdf";
        await env.PRODUCTS_BUCKET.put(objectKey, pageBytes, {
          httpMetadata: { contentType: "application/pdf", cacheControl: "private, no-store" },
          customMetadata: { productId, sellerId: SELLER_ID, sourceProductId: SOURCE_PRODUCT_ID, pageNumber: String(index + 1) }
        });
        uploadedKeys.push(objectKey);
        const number = String(index + 1).padStart(2, "0");
        const title = PAGE_TITLE_PREFIX + number;
        const description = "Atsevišķa izdrukājama darba lapa Nr. " + number + " no angļu alfabēta burtnīcas. Vienas lapas cena — 0,99 €. Pilnā 26 lapu burtnīca pieejama par 6,99 €.";
        statements.push(env.DB.prepare("INSERT INTO products (id,seller_user_id,category,price_cents,currency,status) VALUES (?,?,?,?,'EUR','approved')").bind(productId, SELLER_ID, "children-learning", PAGE_PRICE_CENTS));
        statements.push(env.DB.prepare("INSERT INTO product_translations (id,product_id,language,title,description,pdf_object_key) VALUES (?,?,?,?,?,?)").bind(translationId, productId, "lv", title, description, objectKey));
      }

      const bundles = [
        { count: 3, price: 249, title: "Angļu alfabēts — 3 lapu komplekts", description: "Trīs pirmās darba lapas vienā PDF komplektā. Izdevīgāk nekā iegādāties trīs lapas atsevišķi." },
        { count: 6, price: 399, title: "Angļu alfabēts — 6 lapu komplekts", description: "Sešas pirmās darba lapas vienā PDF komplektā. Izdevīgāk nekā iegādāties sešas lapas atsevišķi." }
      ];
      for (const bundle of bundles) {
        const productId = crypto.randomUUID();
        const translationId = crypto.randomUUID();
        const bundlePdf = await PDFDocument.create();
        const selectedPages = Array.from({ length: bundle.count }, (_, pageIndex) => pageIndex);
        const copiedPages = await bundlePdf.copyPages(sourcePdf, selectedPages);
        for (const page of copiedPages) bundlePdf.addPage(page);
        const bundleBytes = await bundlePdf.save();
        const objectKey = "products/" + SELLER_ID + "/bundles/" + productId + ".pdf";
        await env.PRODUCTS_BUCKET.put(objectKey, bundleBytes, {
          httpMetadata: { contentType: "application/pdf", cacheControl: "private, no-store" },
          customMetadata: { productId, sellerId: SELLER_ID, sourceProductId: SOURCE_PRODUCT_ID, bundlePages: String(bundle.count) }
        });
        uploadedKeys.push(objectKey);
        statements.push(env.DB.prepare("INSERT INTO products (id,seller_user_id,category,price_cents,currency,status) VALUES (?,?,?,?,'EUR','approved')").bind(productId, SELLER_ID, "children-learning", bundle.price));
        statements.push(env.DB.prepare("INSERT INTO product_translations (id,product_id,language,title,description,pdf_object_key) VALUES (?,?,?,?,?,?)").bind(translationId, productId, "lv", bundle.title, bundle.description, objectKey));
      }
      await env.DB.batch(statements);
    } catch (error) {
      for (const key of uploadedKeys) await env.PRODUCTS_BUCKET.delete(key).catch(() => {});
      throw error;
    }
    return json({ created: pageCount + 2, sheets: pageCount, bundles: 2, pagePriceCents: PAGE_PRICE_CENTS, threePageBundleCents: 249, sixPageBundleCents: 399, fullBookPriceCents: 699 });
  } catch (error) {
    console.error("Split workbook into worksheets failed:", error);
    return json({ error: "Neizdevās izveidot atsevišķās darba lapas." }, 500);
  }
}
