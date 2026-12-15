package com.metritag.hmg;

import com.deepoove.poi.XWPFTemplate;
import com.deepoove.poi.config.Configure;
import com.deepoove.poi.data.Tables;
import com.deepoove.poi.policy.TableRenderPolicy;
import com.deepoove.poi.template.run.RunTemplate;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import java.util.zip.ZipInputStream;
import javax.xml.stream.XMLInputFactory;
import javax.xml.stream.XMLStreamConstants;
import javax.xml.stream.XMLStreamException;
import org.apache.poi.xwpf.usermodel.XWPFParagraph;
import org.ddr.poi.html.HtmlRenderPolicy;
import org.jsoup.Jsoup;
import org.jsoup.safety.Safelist;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
class ExportWordRenderer {
 private static final int MAX_EXPANDED_BYTES = 70 * 1024 * 1024;
 private static final Pattern EXTERNAL_FIELD = Pattern.compile(
  "(?:INCLUDETEXT|INCLUDEPICTURE|DDEAUTO|DDE|DATABASE|LINK|IMPORT)\\b", Pattern.CASE_INSENSITIVE);
 private static final Pattern IMAGE = Pattern.compile("data:image/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+");
 private final String soffice;
 private final String fontConfig;

 ExportWordRenderer(@Value("${hmg.export.soffice:soffice}") String soffice,
                    @Value("${hmg.export.fontconfig-file:}") String fontConfig) {
  this.soffice = soffice;
  this.fontConfig = fontConfig;
 }

 void validate(byte[] file, TemplateSchema schema) {
  inspect(file);
  try (var word = compile(file, schema)) { markers(word, schema); }
  catch (ResponseStatusException error) { throw error; }
  catch (Exception error) { throw invalid("Unable to read the Word template"); }
 }

 byte[] render(byte[] file, TemplateSchema schema, Map<String, Object> values) {
  try (var word = compile(file, schema); var output = new ByteArrayOutputStream()) {
   var model = new HashMap<String, Object>();
   for (var entry : markers(word, schema).entrySet()) {
    var field = entry.getValue();
    Object value = values.get(field.id());
    if (value == null && field.required()) throw invalid("Missing task field: " + field.label());
    Object rendered = switch (field.format()) {
     case RICH -> cleanHtml(Objects.toString(value, ""));
     case TABLE -> renderTable(field, value);
     default -> Objects.toString(value, "");
    };
    model.put(entry.getKey(), rendered);
   }
   if (word.getXWPFDocument().getStyles() == null) word.getXWPFDocument().createStyles();
   word.render(model);
   word.write(output);
   return output.toByteArray();
  } catch (ResponseStatusException error) { throw error; }
  catch (Exception error) { throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Cannot render task data into the Word template", error); }
 }

 private XWPFTemplate compile(byte[] file, TemplateSchema schema) {
  var config = Configure.builder().buildGrammerRegex("[^{}]+")
   .setRenderDataComputeFactory(env -> key -> ((Map<?, ?>) env.getRoot()).get(key));
  for (var field : schema.fields()) {
   if (field.format() == TemplateSchema.Format.RICH) config.bind(marker(field), new HtmlRenderPolicy());
   if (field.format() == TemplateSchema.Format.TABLE) config.bind(marker(field), new TableRenderPolicy());
  }
  return XWPFTemplate.compile(new ByteArrayInputStream(file), config.build());
 }

 private Map<String, TemplateSchema.Field> markers(XWPFTemplate word, TemplateSchema schema) {
  var available = new HashMap<String, TemplateSchema.Field>();
  for (var field : schema.fields()) available.put(marker(field), field);
  var used = new HashMap<String, TemplateSchema.Field>();
  for (var element : word.getElementTemplates()) {
   if (!(element instanceof RunTemplate run) || !element.toString().strip().startsWith("{{")) {
    throw invalid("Unsupported marker in the Word template");
   }
   var key = run.getTagName();
   var field = available.get(key);
   if (field == null) throw invalid("Unknown or incompatible field marker: " + key);
   if (field.format() == TemplateSchema.Format.RICH || field.format() == TemplateSchema.Format.TABLE) {
    if (!(run.getRun().getParent() instanceof XWPFParagraph paragraph)
     || !paragraph.getText().strip().equals("{{" + key + "}}")) {
     throw invalid("Place the rich text or table marker in its own paragraph: " + key);
    }
   }
   used.put(key, field);
  }
  if (used.isEmpty()) throw invalid("No field markers were found in the Word template");
  return used;
 }

 private String marker(TemplateSchema.Field field) {
  return switch (field.format()) {
   case RICH -> "rich:" + field.id();
   case TABLE -> "table:" + field.id();
   default -> field.id();
  };
 }

 private Object renderTable(TemplateSchema.Field field, Object value) {
  if (!(value instanceof List<?> rows) || rows.isEmpty()) return null;
  var out = Tables.ofAutoWidth();
  out.addRow(com.deepoove.poi.data.Rows.create(field.columns().stream().map(TemplateSchema.Column::label).toArray(String[]::new)));
  for (var row : rows) {
   if (!(row instanceof Map<?, ?> cells)) throw invalid("Invalid saved table field: " + field.label());
   out.addRow(com.deepoove.poi.data.Rows.create(field.columns().stream()
    .map(column -> Objects.toString(cells.get(column.id()), "")).toArray(String[]::new)));
  }
  return out.create();
 }

 private String cleanHtml(String html) {
  var document = Jsoup.parseBodyFragment(html);
  document.select("img").forEach(element -> {
   if (!IMAGE.matcher(element.attr("src")).matches()) {
    throw invalid("Rich text contains an image that is not stored in the task");
   }
  });
  var allowed = Safelist.none().addTags("p", "div", "br", "span", "strong", "b", "em", "i", "u", "s",
   "ul", "ol", "li", "h1", "h2", "h3", "blockquote", "table", "thead", "tbody", "tr", "th", "td", "img")
   .addAttributes("td", "colspan", "rowspan").addAttributes("th", "colspan", "rowspan")
   .addAttributes("img", "src", "alt");
  return Jsoup.clean(document.body().html(), allowed);
 }

 private void inspect(byte[] file) {
  int expanded = 0;
  boolean hasDocument = false;
  var parts = new java.util.HashSet<String>();
  try (var zip = new ZipInputStream(new ByteArrayInputStream(file))) {
   for (var entry = zip.getNextEntry(); entry != null; entry = zip.getNextEntry()) {
    var name = entry.getName().toLowerCase(Locale.ROOT);
    if (!parts.add(name) || parts.size() > 1000 || name.contains("vbaproject") || name.startsWith("word/embeddings/")) {
     throw invalid("Duplicate, embedded, or unsupported Word package content");
    }
    hasDocument |= name.equals("word/document.xml");
    boolean scan = name.endsWith(".rels") || name.startsWith("word/") && name.endsWith(".xml");
    var bytes = scan ? new ByteArrayOutputStream() : null;
    var buffer = new byte[8192];
    for (int count = zip.read(buffer); count != -1; count = zip.read(buffer)) {
     expanded += count;
     if (expanded > MAX_EXPANDED_BYTES) throw invalid("Expanded Word template is too large");
     if (scan) bytes.write(buffer, 0, count);
    }
    if (scan) checkReferences(bytes.toByteArray());
   }
  } catch (IOException error) { throw invalid("This file is not a readable Word document"); }
  if (!hasDocument) throw invalid("This file is not a readable Word document");
 }

 private void checkReferences(byte[] xml) {
  var factory = XMLInputFactory.newFactory();
  factory.setProperty(XMLInputFactory.SUPPORT_DTD, false);
  factory.setProperty(XMLInputFactory.IS_SUPPORTING_EXTERNAL_ENTITIES, false);
  var instructions = new StringBuilder();
  try {
   var reader = factory.createXMLStreamReader(new ByteArrayInputStream(xml));
   try {
    while (reader.hasNext()) {
     int event = reader.next();
     if (event == XMLStreamConstants.DTD) throw invalid("Remove document type declarations");
     if (event != XMLStreamConstants.START_ELEMENT) continue;
     String tag = reader.getLocalName();
     if ("instrText".equals(tag)) {
      instructions.append(reader.getElementText());
      continue;
     }
     if ("fldChar".equals(tag) || "p".equals(tag)) instructions.append(' ');
     for (int i = 0; i < reader.getAttributeCount(); i++) {
      String attribute = reader.getAttributeLocalName(i);
      String value = reader.getAttributeValue(i);
      if ("TargetMode".equalsIgnoreCase(attribute) && "External".equalsIgnoreCase(value)) {
       throw invalid("Remove external links from the Word template");
      }
      if ("fldSimple".equals(tag) && "instr".equals(attribute)) instructions.append(' ').append(value).append(' ');
     }
    }
   } finally { reader.close(); }
  } catch (XMLStreamException error) {
   throw invalid("Invalid XML in the Word template");
  }
  if (EXTERNAL_FIELD.matcher(instructions).find()) throw invalid("Remove external Word fields");
 }

 byte[] pdf(byte[] word) {
  Path folder = null;
  Process process = null;
  try {
   folder = Files.createTempDirectory("hmg-docx-export-");
   Path input = folder.resolve("out.docx");
   Path output = folder.resolve("out.pdf");
   Files.write(input, word);
   var converter = new ProcessBuilder(soffice, "-env:UserInstallation=" + folder.resolve("profile").toUri(),
    "--headless", "--convert-to", "pdf:writer_pdf_Export", "--outdir", folder.toString(), input.toString())
    .redirectErrorStream(true).redirectOutput(ProcessBuilder.Redirect.DISCARD);
   if (!fontConfig.isBlank()) converter.environment().put("FONTCONFIG_FILE", fontConfig);
   process = converter.start();
   if (!process.waitFor(60, TimeUnit.SECONDS) || process.exitValue() != 0 || !Files.isRegularFile(output)) {
    throw new IOException("PDF conversion failed");
   }
   return Files.readAllBytes(output);
  } catch (InterruptedException error) {
   Thread.currentThread().interrupt();
   throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "PDF conversion was interrupted");
  } catch (IOException error) {
   throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "PDF conversion is unavailable");
  } finally {
   if (process != null && process.isAlive()) process.destroyForcibly();
   if (folder != null) try (var files = Files.walk(folder)) {
    for (var path : files.sorted(Comparator.reverseOrder()).toList()) Files.deleteIfExists(path);
   } catch (IOException ignored) { /* Do not mask the conversion result. */ }
  }
 }

 private ResponseStatusException invalid(String message) {
  return new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, message);
 }
}
