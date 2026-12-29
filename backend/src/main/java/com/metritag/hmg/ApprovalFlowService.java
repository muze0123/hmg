package com.metritag.hmg;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * OpenData owns definitions, assignment resolution and every workflow transition.
 * This bridge persists business bindings and submission rounds, forwards trusted
 * identity only with an explicitly configured service credential, and never falls
 * back to local approval when the workflow service is unavailable.
 */
@Service
public class ApprovalFlowService {
 private static final Set<String> FORMS = Set.of("task-fill-template", "document-export-template", "certificate-management");
 private static final Set<String> ACTIONS = Set.of("approve", "reject", "submit", "return", "transfer", "read", "withdraw");
 private final JdbcTemplate jdbc;
 private final ObjectMapper json;
 private final String baseUrl;
 private final String serviceToken;
 private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
 public record FlowView(boolean configured, JsonNode current, List<JsonNode> rounds) {}
 private record Binding(String id, String owner) {}
 private record Round(String key, String hash, JsonNode receipt) {}

 public ApprovalFlowService(JdbcTemplate jdbc, ObjectMapper json,
    @Value("${hmg.workflow.url:}") String baseUrl,
    @Value("${hmg.workflow.service-token:}") String serviceToken) {
  this.jdbc = jdbc; this.json = json;
  this.baseUrl = baseUrl.strip().replaceAll("/+$", "");
  this.serviceToken = serviceToken.strip();
  if (!this.baseUrl.isEmpty()) {
   var uri = URI.create(this.baseUrl);
   if (!Set.of("http", "https").contains(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null
       || uri.getQuery() != null || uri.getFragment() != null) throw new IllegalArgumentException("Invalid OpenData workflow URL");
  }
 }
 public boolean configured() { return !baseUrl.isEmpty(); }

 @Transactional
 public FlowView get(String form, String objectId, Actor actor) {
  validate(form, objectId);
  var binding = binding(form, objectId, actor, false);
  if (binding == null) return new FlowView(configured(), null, List.of());
  var rounds = rounds(binding.id());
  if (configured()) {
   var refreshed = new ArrayList<Round>();
   for (var round : rounds) {
    var receipt = round.receipt().deepCopy();
    var instance = receipt.path("instance");
    if (instance.isObject() && instance.hasNonNull("id")) {
     var latest = remote("GET", "instances/" + safeId(instance.path("id").asText()), null, actor);
     ((ObjectNode) receipt).set("instance", latest);
     ((ObjectNode) receipt).put("status", latest.path("status").asText());
     ((ObjectNode) receipt).put("approvalResult", approvalResult(latest.path("status").asText()));
     persist(binding.id(), round.key(), receipt);
    }
    refreshed.add(new Round(round.key(), round.hash(), receipt));
   }
   rounds = refreshed;
   if (!rounds.isEmpty()) syncExport(form, objectId, rounds.get(rounds.size() - 1).receipt(), actor);
  }
  return view(rounds);
 }

 @Transactional
 public FlowView submit(String form, String objectId, String requestId, JsonNode context, Actor actor) {
  validate(form, objectId); requireConfigured();
  if (requestId == null || !requestId.matches("[A-Za-z0-9._-]{1,128}")) bad("Invalid submission request id");
  if (context != null && !context.isObject()) bad("Workflow context must be an object");
  authorizeExportSubmission(form, objectId, actor);
  var binding = binding(form, objectId, actor, true);
  if (!actor.user().equals(binding.owner())) forbidden();
  // Assignment, role membership, project state and prior approval decisions are
  // not client-controlled context. Only submitted form values cross this boundary;
  // a future platform directory adapter must supply authoritative assignment data.
  ObjectNode normalized = json.createObjectNode();
  if (context != null && context.has("formData")) normalized.set("formData", context.get("formData").deepCopy());
  normalized.put("businessId", objectId);
  normalized.put("tenantId", actor.tenant());
  String hash = digest(normalized.toString());
  var prior = rounds(binding.id());
  var repeated = prior.stream().filter(round -> round.key().equals(requestId)).findFirst();
  if (repeated.isPresent()) {
   if (!repeated.get().hash().equals(hash)) conflict("Submission request id reused with different content");
   return view(prior);
  }
  if (!prior.isEmpty() && "running".equals(prior.get(prior.size() - 1).receipt().path("status").asText()))
   conflict("The current approval round is still running");
  ObjectNode body = json.createObjectNode();
  body.put("requestId", digest(binding.id() + ":" + requestId));
  body.put("platformCode", "hmg"); body.put("formCode", form); body.set("context", normalized);
  var receipt = remote("POST", "submissions", body, actor);
  if (!receipt.isObject() || !receipt.has("approvalRequired") || !receipt.hasNonNull("status")) upstream("Invalid workflow submission response");
  jdbc.update("INSERT INTO approval_flow_submission (binding_id, request_key, request_hash, receipt, created_at) VALUES (?, ?, ?, ?, ?)",
   binding.id(), requestId, hash, encode(receipt), OffsetDateTime.now());
  syncExport(form, objectId, receipt, actor);
  return view(rounds(binding.id()));
 }

 @Transactional
 public FlowView action(String form, String objectId, ApprovalFlowController.Action input, Actor actor) {
  validate(form, objectId); requireConfigured();
  if (!ACTIONS.contains(input.action())) bad("Unknown workflow action");
  var binding = binding(form, objectId, actor, false);
  if (binding == null) missing();
  var rounds = rounds(binding.id());
  if (rounds.isEmpty()) missing();
  var latest = rounds.get(rounds.size() - 1);
  var instance = latest.receipt().path("instance");
  if (!instance.hasNonNull("id")) conflict("This submission has no approval instance");
  ObjectNode body = json.createObjectNode(); body.put("revision", input.revision());
  if (input.requestId() != null) body.put("requestId", input.requestId());
  String operation;
  if ("read".equals(input.action())) {
   if (input.nodeId() == null || input.nodeId().isBlank()) bad("A copy node is required");
   operation = "read"; body.put("nodeId", input.nodeId());
  } else if ("withdraw".equals(input.action())) operation = "withdraw";
  else {
   if (input.taskId() == null || input.taskId().isBlank()) bad("An active workflow task is required");
   if (Set.of("approve", "reject", "transfer").contains(input.action()) && (input.comment() == null || input.comment().isBlank()))
    bad("An approval opinion or transfer reason is required");
   if ("transfer".equals(input.action()) && (input.target() == null || input.target().isBlank())) bad("A transfer recipient is required");
   operation = "action"; body.put("taskId", input.taskId()); body.put("action", input.action());
   if (input.target() != null) body.put("target", input.target());
   if (input.comment() != null) body.put("comment", input.comment());
  }
  var updated = remote("POST", "instances/" + safeId(instance.path("id").asText()) + "/" + operation, body, actor);
  ObjectNode receipt = ((ObjectNode) latest.receipt()).deepCopy(); receipt.set("instance", updated);
  receipt.put("status", updated.path("status").asText()); receipt.put("approvalResult", approvalResult(updated.path("status").asText()));
  persist(binding.id(), latest.key(), receipt);
  syncExport(form, objectId, receipt, actor);
  return view(rounds(binding.id()));
 }

 /** Existing single-review endpoints must not bypass an OpenData-bound workflow. */
 public boolean bound(String form, String objectId, Actor actor) {
  var binding = binding(form, objectId, actor, false);
  return binding != null && !rounds(binding.id()).isEmpty();
 }

 private Binding binding(String form, String objectId, Actor actor, boolean create) {
  String id = digest(actor.tenant() + "\n" + form + "\n" + objectId);
  var found = jdbc.query("SELECT id, owner_id FROM approval_flow_binding WHERE id = ? AND tenant_id = ? FOR UPDATE",
   (rs, n) -> new Binding(rs.getString(1), rs.getString(2)), id, actor.tenant());
  if (!found.isEmpty()) return found.getFirst();
  if (!create) return null;
  jdbc.update("INSERT INTO approval_flow_binding (id, tenant_id, form_code, object_id, owner_id) VALUES (?, ?, ?, ?, ?)",
   id, actor.tenant(), form, objectId, actor.user());
  return new Binding(id, actor.user());
 }
 private List<Round> rounds(String id) {
  return jdbc.query("SELECT request_key, request_hash, receipt FROM approval_flow_submission WHERE binding_id = ? ORDER BY created_at, request_key",
   (rs, n) -> new Round(rs.getString(1), rs.getString(2), decode(rs.getString(3))), id);
 }
 private FlowView view(List<Round> rounds) {
  var receipts = rounds.stream().map(Round::receipt).toList();
  return new FlowView(configured(), receipts.isEmpty() ? null : receipts.getLast(), receipts);
 }
 private void persist(String binding, String key, JsonNode receipt) {
  jdbc.update("UPDATE approval_flow_submission SET receipt = ? WHERE binding_id = ? AND request_key = ?", encode(receipt), binding, key);
 }
 private void authorizeExportSubmission(String form, String objectId, Actor actor) {
  if (!"document-export-template".equals(form)) return;
  var owners = jdbc.query("SELECT created_by FROM export_template WHERE id = ? AND tenant_id = ? FOR UPDATE", (rs, n) -> rs.getString(1), objectId, actor.tenant());
  if (owners.isEmpty()) missing();
  if (!actor.user().equals(owners.getFirst())) forbidden();
 }
 private void syncExport(String form, String objectId, JsonNode receipt, Actor actor) {
  if (!"document-export-template".equals(form)) return;
  String status = switch (receipt.path("status").asText()) {
   case "completed" -> "COMPLETED"; case "rejected" -> "REJECTED"; case "withdrawn", "cancelled" -> "WITHDRAWN"; default -> "REVIEWING";
  };
  // Full node-level evidence stays in the bound instance. The business record is
  // updated only when the round status actually changes; GET never duplicates history.
  var existing = jdbc.query("SELECT status, history FROM export_template WHERE id = ? AND tenant_id = ? FOR UPDATE",
   (rs, n) -> new String[]{rs.getString(1), rs.getString(2)}, objectId, actor.tenant());
  if (existing.isEmpty() || status.equals(existing.getFirst()[0])) return;
  var history = decode(existing.getFirst()[1]);
  if (!history.isArray()) upstream("Invalid export template history");
  String action = switch(status) { case "COMPLETED" -> "approve"; case "REJECTED" -> "reject"; case "WITHDRAWN" -> "withdraw"; default -> "submit"; };
  var now = OffsetDateTime.now();
  var event = json.createObjectNode().put("action", action).put("actor", receipt.path("instance").path("initiator").asText(actor.user())).put("time", now.toString());
  // Do not invent an approval opinion from an aggregate status or viewing user.
  var instance = receipt.path("instance");
  JsonNode terminal = null;
  if (instance.path("history").isArray()) for (var item : instance.path("history")) {
   if (Set.of("approve", "reject", "withdrawn", "withdraw", "submit").contains(item.path("code").asText())) terminal = item;
  }
  if (terminal != null) {
   if (terminal.hasNonNull("actor")) event.put("actor", terminal.path("actor").asText());
   if (terminal.hasNonNull("at")) event.put("time", terminal.path("at").asText());
   if (terminal.hasNonNull("comment")) event.put("opinion", terminal.path("comment").asText());
  } else if (!receipt.path("approvalRequired").asBoolean()) event.put("action", "workflow-not-required");
  ((com.fasterxml.jackson.databind.node.ArrayNode) history).add(event);
  jdbc.update("UPDATE export_template SET status = ?, opinion = ?, updated_by = ?, updated_at = ?, history = ? WHERE id = ? AND tenant_id = ?",
   status, event.path("opinion").isMissingNode() ? null : event.path("opinion").asText(), event.path("actor").asText(), now, encode(history), objectId, actor.tenant());
 }
 private JsonNode remote(String method, String path, JsonNode body, Actor actor) {
  var builder = HttpRequest.newBuilder(URI.create(baseUrl + "/api/workflow/" + path)).timeout(Duration.ofSeconds(15))
   .header("Accept", "application/json").header("Content-Type", "application/json");
  if (!serviceToken.isEmpty()) {
   builder.header("Authorization", "Bearer " + serviceToken).header("X-Workflow-Actor", actor.user()).header("X-Workflow-Tenant", actor.tenant());
  } else {
   var authentication = SecurityContextHolder.getContext().getAuthentication();
   if (authentication == null || !(authentication.getPrincipal() instanceof Jwt jwt))
    throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Workflow service identity is not configured");
   builder.header("Authorization", "Bearer " + jwt.getTokenValue());
  }
  builder.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(encode(body)));
  try {
   var response = client.send(builder.build(), HttpResponse.BodyHandlers.ofString());
   if (response.statusCode() < 200 || response.statusCode() >= 300) {
    var status = HttpStatus.resolve(response.statusCode());
    throw new ResponseStatusException(status != null && status.is4xxClientError() ? status : HttpStatus.BAD_GATEWAY, "OpenData workflow request was rejected");
   }
   return json.readTree(response.body());
  } catch (InterruptedException error) { Thread.currentThread().interrupt(); throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Workflow request interrupted"); }
  catch (java.io.IOException error) { throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "OpenData workflow service unavailable"); }
 }
 private void requireConfigured() { if (!configured()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "OpenData workflow service is not configured"); }
 private void validate(String form, String id) { if (!FORMS.contains(form)) missing(); if (id == null || id.isBlank() || id.length() > 200) bad("Invalid business object id"); }
 private String safeId(String id) { if (!id.matches("[A-Za-z0-9._-]{1,200}")) { upstream("Invalid workflow instance id"); } return id; }
 private String approvalResult(String status) { return "completed".equals(status) ? "approved" : "rejected".equals(status) ? "rejected" : "pending"; }
 private String encode(JsonNode value) { try { return json.writeValueAsString(value); } catch (JsonProcessingException error) { throw new IllegalStateException(error); } }
 private JsonNode decode(String value) { try { return json.readTree(value); } catch (JsonProcessingException error) { throw new IllegalStateException("Invalid workflow snapshot", error); } }
 private static String digest(String value) { try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8))); } catch (java.security.NoSuchAlgorithmException error) { throw new IllegalStateException(error); } }
 private void bad(String message) { throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message); }
 private void conflict(String message) { throw new ResponseStatusException(HttpStatus.CONFLICT, message); }
 private void forbidden() { throw new ResponseStatusException(HttpStatus.FORBIDDEN); }
 private void missing() { throw new ResponseStatusException(HttpStatus.NOT_FOUND); }
 private void upstream(String message) { throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, message); }
}
