package com.metritag.hmg;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.util.List;
import java.util.Map;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class ExportWordRendererTest {
 @Test
 void generatesNativeTableAndEmbedsRichTextImage() throws Exception {
  byte[] template;
  try (var document = new XWPFDocument(); var output = new ByteArrayOutputStream()) {
   var split = document.createParagraph();
   split.createRun().setText("Text {{mass");
   split.createRun().setText(".value}}");
   document.createParagraph().createRun().setText("{{rich:diagram}}");
   document.createParagraph().createRun().setText("{{table:measurements}}");
   var footer = document.createFooter(org.apache.poi.wp.usermodel.HeaderFooterType.DEFAULT);
   var page = footer.createParagraph();
   page.createRun().getCTR().addNewFldChar().setFldCharType(org.openxmlformats.schemas.wordprocessingml.x2006.main.STFldCharType.BEGIN);
   page.createRun().getCTR().addNewInstrText().setStringValue(" PAGE ");
   page.createRun().getCTR().addNewFldChar().setFldCharType(org.openxmlformats.schemas.wordprocessingml.x2006.main.STFldCharType.END);
   document.write(output);
   template = output.toByteArray();
  }
  var schema = new TemplateSchema("R138", "1", "R138", TaskTree.Kind.TECHNICAL, "R138", List.of(
   new TemplateSchema.Field("mass.value", "Mass", TemplateSchema.Format.NUMBER, true, null, null, null, null),
   new TemplateSchema.Field("diagram", "Diagram", TemplateSchema.Format.RICH, true, null, null, null, null),
   new TemplateSchema.Field("measurements", "Measurements", TemplateSchema.Format.TABLE, true, null, null, null,
    List.of(new TemplateSchema.Column("reading", "Reading", TemplateSchema.Format.NUMBER, true)))
  ));
  var renderer = new ExportWordRenderer("soffice", "");
  renderer.validate(template, schema);
  var png = new ByteArrayOutputStream();
  javax.imageio.ImageIO.write(new java.awt.image.BufferedImage(10, 10, java.awt.image.BufferedImage.TYPE_INT_RGB), "png", png);
  String image = java.util.Base64.getEncoder().encodeToString(png.toByteArray());
  byte[] document = renderer.render(template, schema, Map.of(
   "mass.value", 0,
   "diagram", "<p>Before</p><p><img src=\"data:image/png;base64," + image + "\"></p><p>After</p>",
   "measurements", List.of(Map.of("reading", 7), Map.of("reading", 8))
  ));
  try (var result = new XWPFDocument(new ByteArrayInputStream(document))) {
   assertThat(result.getParagraphs()).extracting(org.apache.poi.xwpf.usermodel.XWPFParagraph::getText)
    .anyMatch(text -> text.equals("Text 0")).anyMatch(text -> text.contains("Before")).anyMatch(text -> text.contains("After"));
   assertThat(result.getAllPictures()).hasSize(1);
   assertThat(result.getTables().getFirst().getRows()).hasSize(3);
   assertThat(result.getTables().getFirst().getRow(2).getCell(0).getText()).isEqualTo("8");
  }
 }
}
