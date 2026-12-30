package com.metritag.hmg;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import java.util.UUID;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static org.assertj.core.api.Assertions.*;
@SpringBootTest(properties={"spring.datasource.url=jdbc:h2:mem:hmgtest;MODE=PostgreSQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE"})
@AutoConfigureMockMvc
@ActiveProfiles("dev")
class TaskApiTest {
 @Autowired MockMvc mvc;
 @Autowired ObjectMapper json;
 @Autowired JdbcTemplate jdbc;
 String auth(String user) { return "Basic " + java.util.Base64.getEncoder().encodeToString((user+":development-only").getBytes(java.nio.charset.StandardCharsets.UTF_8)); }
 JsonNode send(String path, String body, String user) throws Exception {
  return json.readTree(mvc.perform(post(path).header("Authorization",auth(user)).contentType(MediaType.APPLICATION_JSON).content(body))
   .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
 }
 JsonNode create(String key) throws Exception {
  return json.readTree(mvc.perform(post("/api/v1/tasks").header("Authorization",auth("a.executor"))
   .header("Idempotency-Key",key).contentType(MediaType.APPLICATION_JSON)
   .content("{\"name\":\"Task\",\"vehicleId\":\"vehicle-1\",\"workflowVersion\":\"workflow-v1\",\"reviewers\":[\"a.reviewer\"]}"))
   .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
 }
 @org.junit.jupiter.api.BeforeEach void templateFixture() throws Exception {
  if (jdbc.queryForObject("SELECT COUNT(*) FROM template_version WHERE id='T-v1'",Integer.class)==0) {
   String schema="{\"templateId\":\"T\",\"revision\":\"1\",\"name\":\"Technical\",\"kind\":\"TECHNICAL\",\"regulationId\":\"R1\",\"fields\":[{\"id\":\"mass\",\"label\":\"Mass\",\"format\":\"NUMBER\",\"required\":true,\"minimum\":1}]}";
   jdbc.update("INSERT INTO template_version(id,tenant_id,template_id,revision,published,schema_json) VALUES(?,?,?,?,?,?)","T-v1","a","T","1",true,schema);
  }
 }
 @Test void fullHierarchyIsTenantScopedLockedAndTransactional() throws Exception {
  String key=UUID.randomUUID().toString(); var task=create(key); String id=task.get("id").asText();
  assertThat(create(key).get("id").asText()).isEqualTo(id);
  mvc.perform(get("/api/v1/tasks/"+id).header("Authorization",auth("b.executor"))).andExpect(status().isNotFound());
  String prefix="/api/v1/tasks/"+id+"/nodes/";
  String child="{\"kind\":\"TECHNICAL\",\"executor\":\"a.executor\",\"reviewers\":[\"a.reviewer\"]}";
  task=send(prefix+id+"/configure","{\"version\":0,\"children\":["+child+"]}","a.executor");
  String section=task.at("/task/root/children/0/id").asText();
  task=send(prefix+section+"/configure","{\"version\":"+task.get("version")+",\"children\":[{\"kind\":\"TECHNICAL\",\"regulationId\":\"R1\",\"templateVersionId\":\"T-v1\",\"executor\":\"a.executor\",\"reviewers\":[\"a.reviewer\"]}]}","a.executor");
  String sub=task.at("/task/root/children/0/children/0/id").asText();
  task=send(prefix+sub+"/actions/save","{\"version\":"+task.get("version")+",\"values\":{\"mass\":123}}","a.executor");
  task=send(prefix+sub+"/actions/submit","{\"version\":"+task.get("version")+"}","a.executor");
  mvc.perform(post(prefix+sub+"/actions/approve").header("Authorization",auth("a.executor")).contentType(MediaType.APPLICATION_JSON)
   .content("{\"version\":"+task.get("version")+"}")).andExpect(status().isConflict());
  task=send(prefix+sub+"/actions/reject","{\"version\":"+task.get("version")+",\"comment\":\"Fix value\"}","a.reviewer");
  task=send(prefix+sub+"/actions/submit","{\"version\":"+task.get("version")+"}","a.executor");
  task=send(prefix+sub+"/actions/approve","{\"version\":"+task.get("version")+"}","a.reviewer");
  assertThat(task.at("/task/root/children/0/state").asText()).isEqualTo("REVIEWING");
  mvc.perform(post(prefix+sub+"/actions/save").header("Authorization",auth("a.executor")).contentType(MediaType.APPLICATION_JSON)
   .content("{\"version\":"+task.get("version")+",\"values\":{}}")).andExpect(status().isConflict());
  task=send(prefix+section+"/actions/approve","{\"version\":"+task.get("version")+"}","a.reviewer");
  assertThat(task.at("/task/root/state").asText()).isEqualTo("REVIEWING");
  task=send(prefix+id+"/actions/approve","{\"version\":"+task.get("version")+"}","a.reviewer");
  assertThat(task.at("/task/root/state").asText()).isEqualTo("COMPLETED");
  assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM outbox_event WHERE aggregate_id=?",Integer.class,id)).isEqualTo(1);
 }
 @Test void exportsCompletedSubtaskWithSavedWordTemplate() throws Exception {
  var task = create(UUID.randomUUID().toString());
  String id = task.get("id").asText();
  String prefix = "/api/v1/tasks/" + id + "/nodes/";
  task = send(prefix + id + "/configure", """
   {"version":0,"children":[{"kind":"TECHNICAL","executor":"a.executor","reviewers":["a.reviewer"]}]}
   """, "a.executor");
  String section = task.at("/task/root/children/0/id").asText();
  task = send(prefix + section + "/configure",
   "{\"version\":" + task.get("version") + ",\"children\":[{\"kind\":\"TECHNICAL\",\"regulationId\":\"R1\",\"templateVersionId\":\"T-v1\",\"executor\":\"a.executor\",\"reviewers\":[\"a.reviewer\"]}]}", "a.executor");
  String subtask = prefix + task.at("/task/root/children/0/children/0/id").asText();
  mvc.perform(get(subtask + "/export-templates").header("Authorization", auth("a.executor"))).andExpect(status().isConflict());

  var invalid = new org.springframework.mock.web.MockMultipartFile("document", "unknown.docx", "application/octet-stream", word("{{unknown}}"));
  mvc.perform(multipart("/api/v1/export-templates").file(invalid).param("name", "Invalid").param("versionId", "T-v1")
   .header("Authorization", auth("a.executor"))).andExpect(status().isUnprocessableEntity());

  var upload = new org.springframework.mock.web.MockMultipartFile("document", "marked.docx", "application/octet-stream", word("Mass: {{mass}}"));
  byte[] metadata = mvc.perform(multipart("/api/v1/export-templates").file(upload).param("name", "Regulation form")
   .param("versionId", "T-v1").param("reviewer", "a.reviewer").param("submit", "false")
   .header("Authorization", auth("a.executor")))
   .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("DRAFT"))
   .andExpect(jsonPath("$.reviewer").value("a.reviewer")).andExpect(jsonPath("$.history[0].action").value("draft"))
   .andReturn().getResponse().getContentAsByteArray();
  String templateId = json.readTree(metadata).get("id").asText();
  mvc.perform(get("/api/v1/export-templates").header("Authorization", auth("b.executor")))
   .andExpect(status().isOk()).andExpect(content().json("[]"));

  task = send(subtask + "/actions/save", "{\"version\":" + task.get("version") + ",\"values\":{\"mass\":123}}", "a.executor");
  task = send(subtask + "/actions/submit", "{\"version\":" + task.get("version") + "}", "a.executor");
  send(subtask + "/actions/approve", "{\"version\":" + task.get("version") + "}", "a.reviewer");
  mvc.perform(get(subtask + "/export-templates").header("Authorization", auth("a.executor")))
   .andExpect(status().isOk()).andExpect(content().json("[]"));
  String templatePath = "/api/v1/export-templates/" + templateId;
  mvc.perform(multipart("/api/v1/export-templates").param("name", " regulation FORM ").param("versionId", "T-v1")
   .header("Authorization", auth("a.executor"))).andExpect(status().isConflict());
  mvc.perform(multipart("/api/v1/export-templates").param("id", templateId).param("name", "Regulation form")
   .param("reviewer", "a.reviewer").param("versionId", "T-v1").header("Authorization", auth("a.executor")))
   .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("REVIEWING"));
  mvc.perform(get(subtask + "/export-templates").header("Authorization", auth("a.executor")))
   .andExpect(status().isOk()).andExpect(content().json("[]"));
  mvc.perform(post(templatePath + "/actions").header("Authorization", auth("a.executor"))
   .contentType(MediaType.APPLICATION_JSON).content("{\"action\":\"approve\"}")).andExpect(status().isForbidden());
  mvc.perform(post(subtask + "/export").header("Authorization", auth("a.executor"))
   .contentType(MediaType.APPLICATION_JSON).content("{\"templateId\":\"" + templateId + "\",\"format\":\"docx\"}"))
   .andExpect(status().isConflict());
  var rejected = send(templatePath + "/actions", "{\"action\":\"reject\",\"opinion\":\"Revise the template\"}", "a.reviewer");
  assertThat(rejected.get("status").asText()).isEqualTo("REJECTED");
  mvc.perform(multipart("/api/v1/export-templates").param("id", templateId).param("name", "Regulation form")
   .param("removeDocument", "true").param("versionId", "T-v1").header("Authorization", auth("a.executor")))
   .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("DRAFT")).andExpect(jsonPath("$.fileName").isEmpty());
  mvc.perform(get(templatePath + "/document").header("Authorization", auth("a.executor"))).andExpect(status().isNotFound());
  mvc.perform(multipart("/api/v1/export-templates").param("id", templateId).param("name", "Regulation form")
   .param("reviewer", "a.reviewer").param("versionId", "T-v1").header("Authorization", auth("a.executor")))
   .andExpect(status().isConflict());
  mvc.perform(multipart("/api/v1/export-templates").file(upload).param("id", templateId).param("name", "Regulation form")
   .param("reviewer", "a.reviewer").param("versionId", "T-v1").header("Authorization", auth("a.executor")))
   .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("REVIEWING"));
  var withdrawn = send(templatePath + "/actions", "{\"action\":\"withdraw\"}", "a.executor");
  assertThat(withdrawn.get("status").asText()).isEqualTo("WITHDRAWN");
  mvc.perform(multipart("/api/v1/export-templates").param("id", templateId).param("name", "Regulation form")
   .param("reviewer", "a.reviewer").param("versionId", "T-v1").header("Authorization", auth("a.executor")))
   .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("REVIEWING"));
  mvc.perform(post(templatePath + "/actions").header("Authorization", auth("a.reviewer"))
   .contentType(MediaType.APPLICATION_JSON).content("{\"action\":\"reject\",\"opinion\":\"  \"}"))
   .andExpect(status().isBadRequest());
  var approved = send(templatePath + "/actions", "{\"action\":\"approve\"}", "a.reviewer");
  assertThat(approved.get("status").asText()).isEqualTo("COMPLETED");
  assertThat(approved.get("updatedBy").asText()).isEqualTo("a.reviewer");
  var history = approved.get("history");
  assertThat(history.get(history.size() - 1).get("action").asText()).isEqualTo("approve");
  assertThat(history.get(history.size() - 1).get("actor").asText()).isEqualTo("a.reviewer");
  mvc.perform(get(subtask + "/export-templates").header("Authorization", auth("a.executor")))
   .andExpect(status().isOk()).andExpect(jsonPath("$[?(@.id == '" + templateId + "')]").exists());
  var output = mvc.perform(post(subtask + "/export").header("Authorization", auth("a.executor"))
   .contentType(MediaType.APPLICATION_JSON).content("{\"templateId\":\"" + templateId + "\",\"format\":\"docx\"}"))
   .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
  try (var result = new org.apache.poi.xwpf.usermodel.XWPFDocument(new java.io.ByteArrayInputStream(output))) {
   assertThat(result.getParagraphs().getFirst().getText()).isEqualTo("Mass: 123");
  }
  mvc.perform(delete(templatePath).header("Authorization", auth("a.executor"))).andExpect(status().isNoContent());
  mvc.perform(get(subtask + "/export-templates").header("Authorization", auth("a.executor")))
   .andExpect(status().isOk()).andExpect(content().json("[]"));
 }

 private byte[] word(String value) throws Exception {
  try (var doc = new org.apache.poi.xwpf.usermodel.XWPFDocument(); var output = new java.io.ByteArrayOutputStream()) {
   doc.createParagraph().createRun().setText(value);
   doc.write(output);
   return output.toByteArray();
  }
 }

 @Test void rejectsUnauthenticatedCalls() throws Exception { mvc.perform(get("/api/v1/tasks/unknown")).andExpect(status().isUnauthorized()); }
 @Test void rejectsDuplicateSectionsAndStaleVersion() throws Exception {
  var task=create(UUID.randomUUID().toString()); String id=task.get("id").asText();
  String child="{\"kind\":\"TECHNICAL\",\"executor\":\"a.executor\",\"reviewers\":[\"a.reviewer\"]}";
  mvc.perform(post("/api/v1/tasks/"+id+"/nodes/"+id+"/configure").header("Authorization",auth("a.executor")).contentType(MediaType.APPLICATION_JSON)
   .content("{\"version\":0,\"children\":["+child+","+child+"]}")).andExpect(status().isConflict());
  mvc.perform(post("/api/v1/tasks/"+id+"/nodes/"+id+"/configure").header("Authorization",auth("a.executor")).contentType(MediaType.APPLICATION_JSON)
   .content("{\"version\":99,\"children\":["+child+"]}")).andExpect(status().isConflict());
 }
}
