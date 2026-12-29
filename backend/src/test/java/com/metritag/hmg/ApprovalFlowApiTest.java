package com.metritag.hmg;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** HTTP contract test: identity is trusted server-side, not accepted from HMG clients. */
@SpringBootTest(properties={"spring.datasource.url=jdbc:h2:mem:approvalflowtest;MODE=PostgreSQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE"})
@AutoConfigureMockMvc
@ActiveProfiles("dev")
class ApprovalFlowApiTest {
 static final ObjectMapper JSON = new ObjectMapper();
 static final Map<String, ObjectNode> instances = new ConcurrentHashMap<>();
 static final Map<String, ObjectNode> receipts = new ConcurrentHashMap<>();
 static final AtomicInteger submissions = new AtomicInteger();
 static final Map<String, JsonNode> lastActions = new ConcurrentHashMap<>();
 static final HttpServer upstream = startServer();
 @Autowired MockMvc mvc;
 @Autowired ObjectMapper json;
 @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;
 @DynamicPropertySource static void properties(DynamicPropertyRegistry registry) {
  registry.add("hmg.workflow.url", () -> "http://127.0.0.1:" + upstream.getAddress().getPort());
  registry.add("hmg.workflow.service-token", () -> "test-service-credential");
 }
 @AfterAll static void close() { upstream.stop(0); }
 static HttpServer startServer() {
  try {
   var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
   server.createContext("/api/workflow", exchange -> {
    int status = 200; ObjectNode result = JSON.createObjectNode();
    try {
     String actor = exchange.getRequestHeaders().getFirst("X-Workflow-Actor");
     String tenant = exchange.getRequestHeaders().getFirst("X-Workflow-Tenant");
     if (!"Bearer test-service-credential".equals(exchange.getRequestHeaders().getFirst("Authorization")) || actor == null || tenant == null) {
      status = 401;
     } else {
      String path = exchange.getRequestURI().getPath().substring("/api/workflow/".length());
      var raw = exchange.getRequestBody().readAllBytes();
      JsonNode body = raw.length == 0 ? JSON.createObjectNode() : JSON.readTree(raw);
      if (path.equals("submissions")) {
       submissions.incrementAndGet();
       String key = tenant + ":" + body.path("requestId").asText();
       result = receipts.get(key);
       if (result == null) {
        var instance = JSON.createObjectNode().put("id", UUID.randomUUID().toString()).put("status", "running")
         .put("revision", 0).put("tenant", tenant).put("initiator", actor);
        instance.set("context", body.path("context")); instance.putArray("tasks"); instance.putArray("history");
        instances.put(instance.path("id").asText(), instance);
        result = JSON.createObjectNode().put("id", body.path("requestId").asText()).put("status", "running").put("approvalRequired", true);
        result.set("instance", instance.deepCopy()); receipts.put(key, result);
       }
      } else {
       var parts = path.split("/");
       var instance = instances.get(parts[1]);
       if (instance == null || !tenant.equals(instance.path("tenant").asText())) status = 404;
       else if (exchange.getRequestMethod().equals("GET")) result = instance;
       else if (instance.path("revision").asLong() != body.path("revision").asLong()) status = 409;
       else if (actor.equals("a.executor") && parts.length == 3 && parts[2].equals("action")) status = 403;
       else {
        lastActions.put(instance.path("id").asText(), body.deepCopy());
        if (parts[2].equals("withdraw")) instance.put("status", "withdrawn");
        else if (body.path("action").asText().equals("approve")) {
         instance.put("status", "completed");
         instance.withArray("history").add(JSON.createObjectNode().put("code", "approve").put("actor", actor)
          .put("at", "2026-12-24T10:00:00Z").put("comment", body.path("comment").asText()));
        }
        instance.put("revision", instance.path("revision").asLong() + 1); result = instance;
       }
      }
     }
    } catch (Exception error) { status = 500; result = JSON.createObjectNode().put("code", "test-upstream-error"); }
    byte[] response = JSON.writeValueAsBytes(result);
    exchange.getResponseHeaders().set("Content-Type", "application/json");
    exchange.sendResponseHeaders(status, response.length); exchange.getResponseBody().write(response); exchange.close();
   });
   server.start(); return server;
  } catch (IOException error) { throw new IllegalStateException(error); }
 }
 String auth(String user) { return "Basic " + Base64.getEncoder().encodeToString((user + ":development-only").getBytes(StandardCharsets.UTF_8)); }
 JsonNode submit(String path, String body, String user) throws Exception {
  return json.readTree(mvc.perform(post(path + "/submit").header("Authorization", auth(user)).contentType(MediaType.APPLICATION_JSON).content(body))
   .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
 }
 @Test void bindsTenantIdentityAndRetainsRoundsWithoutInventingBusinessStatus() throws Exception {
  String path = "/api/v1/approval-flows/task-fill-template/" + UUID.randomUUID();
  int before = submissions.get();
  String body = "{\"requestId\":\"first\",\"context\":{\"tenantId\":\"forged\",\"businessId\":\"forged\",\"roles\":{\"reviewer\":[\"a.executor\"]},\"projectRoles\":{\"projectOwner\":[\"a.executor\"]},\"responsible\":\"a.executor\",\"approvalResult\":\"approved\",\"formData\":{\"name\":\"模版\"}}}";
  var first = submit(path, body, "a.executor");
  assertThat(first.path("configured").asBoolean()).isTrue();
  assertThat(first.path("rounds").size()).isEqualTo(1);
  assertThat(first.path("current").path("instance").path("context").path("tenantId").asText()).isEqualTo("a");
  assertThat(first.path("current").path("instance").path("initiator").asText()).isEqualTo("a.executor");
  var trustedContext = first.path("current").path("instance").path("context");
  for (String field : new String[]{"roles", "projectRoles", "responsible", "approvalResult"})
   assertThat(trustedContext.has(field)).as("Client must not assign workflow identity or decisions: " + field).isFalse();
  submit(path, body, "a.executor");
  assertThat(submissions.get()).isEqualTo(before + 1);
  mvc.perform(post(path + "/submit").header("Authorization", auth("a.executor")).contentType(MediaType.APPLICATION_JSON)
   .content("{\"requestId\":\"first\",\"context\":{\"formData\":{\"name\":\"different\"}}}"))
   .andExpect(status().isConflict());
  mvc.perform(post(path + "/submit").header("Authorization", auth("a.reviewer")).contentType(MediaType.APPLICATION_JSON)
   .content("{\"requestId\":\"second\",\"context\":{}}"))
   .andExpect(status().isForbidden());
  var otherTenant = json.readTree(mvc.perform(get(path).header("Authorization", auth("b.executor")))
   .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
  assertThat(otherTenant.path("current").isNull()).isTrue();
  mvc.perform(post(path + "/actions").header("Authorization", auth("a.executor")).contentType(MediaType.APPLICATION_JSON)
   .content("{\"revision\":0,\"taskId\":\"review\",\"action\":\"approve\",\"comment\":\"不能越权\"}"))
   .andExpect(status().isForbidden());
  var approved = json.readTree(mvc.perform(post(path + "/actions").header("Authorization", auth("a.reviewer"))
   .contentType(MediaType.APPLICATION_JSON).content("{\"revision\":0,\"taskId\":\"review\",\"action\":\"approve\",\"comment\":\"通过\"}"))
   .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
  assertThat(approved.path("current").path("status").asText()).isEqualTo("completed");
  var second = submit(path, "{\"requestId\":\"second\",\"context\":{}}", "a.executor");
  assertThat(second.path("rounds").size()).isEqualTo(2);
  var loaded = json.readTree(mvc.perform(get(path).header("Authorization", auth("a.reviewer")))
   .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
  assertThat(loaded.path("rounds").get(0).path("status").asText()).isEqualTo("completed");
  assertThat(loaded.path("current").path("status").asText()).isEqualTo("running");
 }
 @Test void forwardsTransferAndReadWithConcurrencyRevisionAndRejectsUnknownForms() throws Exception {
  String path = "/api/v1/approval-flows/certificate-management/" + UUID.randomUUID();
  var first = submit(path, "{\"requestId\":\"one\",\"context\":{}}", "a.executor");
  String id = first.path("current").path("instance").path("id").asText();
  mvc.perform(post(path + "/actions").header("Authorization", auth("a.reviewer")).contentType(MediaType.APPLICATION_JSON)
   .content("{\"revision\":0,\"taskId\":\"review\",\"action\":\"transfer\",\"target\":\"a.executor\",\"comment\":\"请复核\",\"requestId\":\"transfer-one\"}"))
   .andExpect(status().isOk());
  assertThat(lastActions.get(id).path("target").asText()).isEqualTo("a.executor");
  mvc.perform(post(path + "/actions").header("Authorization", auth("a.reviewer")).contentType(MediaType.APPLICATION_JSON)
   .content("{\"revision\":0,\"nodeId\":\"cc-1\",\"action\":\"read\"}"))
   .andExpect(status().isConflict());
  mvc.perform(post(path + "/actions").header("Authorization", auth("a.reviewer")).contentType(MediaType.APPLICATION_JSON)
   .content("{\"revision\":1,\"nodeId\":\"cc-1\",\"action\":\"read\",\"requestId\":\"read-one\"}"))
   .andExpect(status().isOk());
  assertThat(lastActions.get(id).path("nodeId").asText()).isEqualTo("cc-1");
  mvc.perform(get("/api/v1/approval-flows/unknown/example").header("Authorization", auth("a.executor"))).andExpect(status().isNotFound());
  mvc.perform(post(path + "/actions").header("Authorization", auth("b.executor")).contentType(MediaType.APPLICATION_JSON)
   .content("{\"revision\":2,\"nodeId\":\"cc-1\",\"action\":\"read\"}"))
   .andExpect(status().isNotFound());
 }
 @Test void exportSubmissionStartsWorkflowAndBlocksLegacySingleReviewBypass() throws Exception {
  String versionId = UUID.randomUUID().toString();
  String schema = "{\"templateId\":\"ExportBridge\",\"revision\":\"1\",\"name\":\"填写模版\",\"kind\":\"VEHICLE\",\"fields\":[{\"id\":\"mass\",\"label\":\"整备质量\",\"format\":\"NUMBER\",\"required\":true}]}";
  jdbc.update("INSERT INTO template_version(id,tenant_id,template_id,revision,published,schema_json) VALUES(?,?,?,?,?,?)",
   versionId, "a", versionId, "1", true, schema);
  byte[] document;
  try (var doc = new org.apache.poi.xwpf.usermodel.XWPFDocument(); var output = new java.io.ByteArrayOutputStream()) {
   doc.createParagraph().createRun().setText("Mass: {{mass}}"); doc.write(output); document = output.toByteArray();
  }
  var file = new org.springframework.mock.web.MockMultipartFile("document", "车辆配置.docx", "application/octet-stream", document);
  var saved = json.readTree(mvc.perform(multipart("/api/v1/export-templates").file(file)
   .param("name", "车辆配置导出模版" + UUID.randomUUID()).param("versionId", versionId).param("submit", "true")
   .header("Authorization", auth("a.executor")))
   .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
  String id = saved.path("id").asText();
  assertThat(saved.path("status").asText()).isEqualTo("REVIEWING");
  String flowPath = "/api/v1/approval-flows/document-export-template/" + id;
  var flow = json.readTree(mvc.perform(get(flowPath).header("Authorization", auth("a.executor")))
   .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
  assertThat(flow.path("current").path("instance").path("context").path("formData").path("kind").asText()).isEqualTo("VEHICLE");
  mvc.perform(post("/api/v1/export-templates/" + id + "/actions").header("Authorization", auth("a.reviewer"))
   .contentType(MediaType.APPLICATION_JSON).content("{\"action\":\"approve\",\"opinion\":\"不能跳过流程\"}"))
   .andExpect(status().isConflict());
  mvc.perform(post(flowPath + "/actions").header("Authorization", auth("a.reviewer"))
   .contentType(MediaType.APPLICATION_JSON).content("{\"revision\":0,\"taskId\":\"review\",\"action\":\"approve\",\"comment\":\"审批通过\"}"))
   .andExpect(status().isOk());
  assertThat(jdbc.queryForObject("SELECT status FROM export_template WHERE id = ?", String.class, id)).isEqualTo("COMPLETED");
  var history = json.readTree(jdbc.queryForObject("SELECT history FROM export_template WHERE id = ?", String.class, id));
  assertThat(history.get(history.size() - 1).path("actor").asText()).isEqualTo("a.reviewer");
  assertThat(history.get(history.size() - 1).path("opinion").asText()).isEqualTo("审批通过");
  mvc.perform(get(flowPath).header("Authorization", auth("a.executor"))).andExpect(status().isOk());
  assertThat(json.readTree(jdbc.queryForObject("SELECT history FROM export_template WHERE id = ?", String.class, id)).size()).isEqualTo(history.size());
 }

}
