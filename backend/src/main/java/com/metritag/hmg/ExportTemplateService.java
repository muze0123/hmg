package com.metritag.hmg;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Locale;
import org.springframework.dao.DuplicateKeyException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ExportTemplateService {
 enum Status { DRAFT, REVIEWING, COMPLETED, REJECTED, WITHDRAWN }
 record Event(String action, String actor, OffsetDateTime time, String opinion) {}
 record Template(String id, String name, String versionId, TaskTree.Kind kind,
                 String regulation, String versionName, String revision, String fileName,
                 Status status, String reviewer, String opinion, String createdBy, OffsetDateTime createdAt,
                 String updatedBy, OffsetDateTime updatedAt, List<Event> history) {}
 record ExportRequest(String templateId, String format) {}
 record ExportFile(String fileName, String contentType, byte[] bytes) {}
 private record Stored(Template view, byte[] document) {}
 private static final String COLUMNS = "id, name, filing_version_id, file_name, status, reviewer, opinion, "
  + "created_by, created_at, updated_by, updated_at, history";
 private final JdbcTemplate jdbc;
 private final TemplateService versions;
 private final TaskService tasks;
 private final ObjectMapper json;
 private final ExportWordRenderer renderer;
 private final Environment environment;
 private final ApprovalFlowService approvalFlows;

 public ExportTemplateService(JdbcTemplate jdbc, TemplateService versions, TaskService tasks,
                              ObjectMapper json, ExportWordRenderer renderer, Environment environment, ApprovalFlowService approvalFlows) {
  this.jdbc = jdbc; this.versions = versions; this.tasks = tasks;
  this.json = json; this.renderer = renderer; this.environment = environment; this.approvalFlows = approvalFlows;
 }

 private Template metadata(ResultSet row, Actor actor) throws SQLException {
  String versionId = row.getString("filing_version_id");
  var schema = versions.get(versionId, actor).schema();
  String regulation = schema.kind() == TaskTree.Kind.VEHICLE ? null : schema.regulationId();
  return new Template(row.getString("id"), row.getString("name"), versionId, schema.kind(), regulation,
   schema.name(), schema.revision(), row.getString("file_name"), Status.valueOf(row.getString("status")),
   row.getString("reviewer"), row.getString("opinion"), row.getString("created_by"),
   row.getObject("created_at", OffsetDateTime.class), row.getString("updated_by"),
   row.getObject("updated_at", OffsetDateTime.class), readHistory(row.getString("history")));
 }

 private List<Event> readHistory(String value) {
  try { return json.readValue(value, new TypeReference<List<Event>>() {}); }
  catch (JsonProcessingException error) { throw new IllegalStateException("Invalid export template history", error); }
 }

 private String appendHistory(Template previous, Event event) {
  var history = new ArrayList<Event>();
  if (previous != null) {
   history.addAll(previous.history());
   if (history.isEmpty() && previous.createdAt() != null) {
    history.add(new Event("draft", previous.createdBy(), previous.createdAt(), null));
   }
  }
  history.add(event);
  try { return json.writeValueAsString(history); }
  catch (JsonProcessingException error) { throw new IllegalStateException("Could not write export template history", error); }
 }

 private List<Template> find(Actor actor, String versionId) {
  var sql = "SELECT " + COLUMNS + " FROM export_template WHERE tenant_id = ?";
  Object[] args = versionId == null ? new Object[]{actor.tenant()} : new Object[]{actor.tenant(), versionId};
  if (versionId != null) sql += " AND filing_version_id = ? AND status = 'COMPLETED'";
  return jdbc.query(sql + " ORDER BY updated_at DESC NULLS LAST, name, id", (rs, row) -> metadata(rs, actor), args);
 }

 public List<Template> list(Actor actor) { return find(actor, null); }

 public List<String> reviewers(Actor actor) {
  authorizeWrite();
  return SecurityConfiguration.DEV_ACCOUNTS.stream()
   .filter(account -> account.startsWith(actor.tenant() + ".") && !account.equals(actor.user()))
   .toList();
 }

 private void authorizeWrite() {
  if (!environment.matchesProfiles("dev")) {
   throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Platform template permissions are not connected");
  }
 }

 private void authorize(boolean allowed) {
  if (!allowed) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
 }

 private boolean editable(Status status) {
  return status == Status.DRAFT || status == Status.REJECTED || status == Status.WITHDRAWN;
 }

 private void conflict(String detail) {
  throw new ResponseStatusException(HttpStatus.CONFLICT, detail);
 }

 @Transactional
 public Template save(String id, String name, String versionId, MultipartFile file,
                      boolean removeDocument, String reviewer, boolean submit, Actor actor) {
  authorizeWrite();
  if (name == null || name.isBlank() || name.strip().length() > 120) {
   throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A template name of at most 120 characters is required");
  }
  name = name.strip();
  String nameKey = name.toLowerCase(Locale.ROOT);
  var version = versions.get(versionId, actor);
  TaskTree.require(version.published(), "Input template version must be published");
  var existing = id == null || id.isBlank() ? null : load(id, actor, true);
  if (existing != null) {
   authorize(actor.user().equals(existing.view().createdBy()));
   if (!editable(existing.view().status())) conflict("The template cannot be edited in its current status");
  }
  String recordId = existing == null ? UUID.randomUUID().toString() : existing.view().id();
  if (Boolean.TRUE.equals(jdbc.queryForObject(
   "SELECT EXISTS(SELECT 1 FROM export_template WHERE tenant_id = ? AND id <> ? AND LOWER(TRIM(name)) = ?)",
   Boolean.class, actor.tenant(), recordId, nameKey))) throw new BusinessException("EXPORT_TEMPLATE_DUPLICATE_NAME");

  byte[] document = existing == null || removeDocument ? null : existing.document();
  String fileName = existing == null || removeDocument ? null : existing.view().fileName();
  if (file != null && !file.isEmpty()) {
   fileName = file.getOriginalFilename();
   if (fileName == null || !fileName.toLowerCase(Locale.ROOT).endsWith(".docx") || fileName.length() > 255
    || fileName.contains("/") || fileName.contains("\\") || file.getSize() > 10 * 1024 * 1024) {
    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Upload a DOCX file of at most 10 MB");
   }
   try { document = file.getBytes(); }
   catch (IOException error) { throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Could not read the Word document"); }
  }

  Status status = submit ? Status.REVIEWING : Status.DRAFT;
  if ((!approvalFlows.configured() && submit) || reviewer != null) TaskTree.require(reviewer != null && reviewers(actor).contains(reviewer), "Select an eligible reviewer");
  if (submit) {
   TaskTree.require(document != null, "A validated Word document is required for submission");
  }
  if (document != null) renderer.validate(document, version.schema());
  var now = OffsetDateTime.now(ZoneOffset.UTC);
  String history = appendHistory(existing == null ? null : existing.view(),
   new Event(submit ? "submit" : "draft", actor.user(), now, null));
  try {
   if (existing == null) {
    jdbc.update("INSERT INTO export_template (id, tenant_id, name, name_key, filing_version_id, file_name, document,"
     + " status, reviewer, created_by, created_at, updated_by, updated_at, history) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
     recordId, actor.tenant(), name, nameKey, versionId, fileName, document, status.name(), reviewer,
     actor.user(), now, actor.user(), now, history);
   } else {
    jdbc.update("UPDATE export_template SET name = ?, name_key = ?, filing_version_id = ?, file_name = ?, document = ?,"
     + " status = ?, reviewer = ?, opinion = NULL, updated_by = ?, updated_at = ?, history = ? WHERE id = ? AND tenant_id = ?",
     name, nameKey, versionId, fileName, document, status.name(), reviewer, actor.user(), now, history, recordId, actor.tenant());
   }
  } catch (DuplicateKeyException error) { throw new BusinessException("EXPORT_TEMPLATE_DUPLICATE_NAME"); }
  if (submit && approvalFlows.configured()) {
   var context = json.createObjectNode();
   context.set("formData", json.createObjectNode().put("name", name).put("kind", version.schema().kind().name())
    .put("regulation", version.schema().regulationId()).put("versionName", version.schema().name())
    .put("revision", version.schema().revision()).put("fileName", fileName).put("status", "REVIEWING"));
   // A retry of the same transaction reuses the remote idempotency key. A new
   // successful save is a new round and freezes the latest enabled definition.
   approvalFlows.submit("document-export-template", recordId,
    "save-" + recordId + "-" + (existing == null ? 0 : existing.view().history().size()), context, actor);
  }
  return load(recordId, actor, false).view();
 }

 @Transactional
 public Template transition(String id, String action, String opinion, Actor actor) {
  authorizeWrite();
  var view = load(id, actor, true).view();
  if (approvalFlows.bound("document-export-template", id, actor))
   conflict("This template is bound to OpenData; use its active workflow task");
  if (view.status() != Status.REVIEWING) conflict("The template is no longer under review");
  if (action == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "An approval action is required");
  Status status = switch (action) {
   case "withdraw" -> {
    String submitter = view.history().stream().filter(event -> "submit".equals(event.action()))
      .map(Event::actor).reduce((previous, latest) -> latest).orElse(view.createdBy());
    authorize(actor.user().equals(submitter));
    yield Status.WITHDRAWN;
   }
   case "approve", "reject" -> {
    authorize(actor.user().equals(view.reviewer()));
    yield action.equals("approve") ? Status.COMPLETED : Status.REJECTED;
   }
   default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown approval action");
  };
  if ("reject".equals(action) && (opinion == null || opinion.isBlank())) {
   throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Rejection requires a reason");
  }
  if (("approve".equals(action) || "reject".equals(action))
    && opinion != null && opinion.codePointCount(0, opinion.length()) > 200) {
   throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Review opinion must be at most 200 characters");
  }
  var now = OffsetDateTime.now(ZoneOffset.UTC);
  String history = appendHistory(view, new Event(action, actor.user(), now, opinion));
  jdbc.update("UPDATE export_template SET status = ?, opinion = ?, updated_by = ?, updated_at = ?, history = ? WHERE id = ? AND tenant_id = ?",
   status.name(), opinion, actor.user(), now, history, id, actor.tenant());
  return load(id, actor, false).view();
 }

 @Transactional
 public void delete(String id, Actor actor) {
  authorizeWrite();
  var view = load(id, actor, true).view();
  authorize(view.createdBy() == null || actor.user().equals(view.createdBy())
   || (view.status() == Status.REVIEWING && actor.user().equals(view.reviewer())));
  jdbc.update("DELETE FROM export_template WHERE id = ? AND tenant_id = ?", id, actor.tenant());
 }

 public byte[] document(String id, Actor actor) {
  var file = load(id, actor, false).document();
  if (file == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
  return file;
 }

 private Stored load(String id, Actor actor, boolean lock) {
  return jdbc.query("SELECT " + COLUMNS + ", document FROM export_template WHERE id = ? AND tenant_id = ?"
   + (lock ? " FOR UPDATE" : ""),
   (rs, row) -> new Stored(metadata(rs, actor), rs.getBytes("document")), id, actor.tenant())
   .stream().findFirst().orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
 }

 private TaskTree.Node completed(String taskId, String nodeId, Actor actor) {
  var tree = tasks.get(taskId, actor).task();
  var node = tree.node(nodeId);
  if (node == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
  tree.requireAvailable(node);
  TaskTree.require(node.level == TaskTree.Level.SUBTASK && node.state == TaskTree.State.COMPLETED && node.templateSnapshot != null,
   "Only completed subtasks with a bound template can be exported");
  return node;
 }

 public List<Template> eligible(String taskId, String nodeId, Actor actor) {
  var node = completed(taskId, nodeId, actor);
  return find(actor, node.templateVersionId).stream().filter(template -> matches(template, node)).toList();
 }

 private boolean matches(Template template, TaskTree.Node node) {
  return template.status() == Status.COMPLETED && Objects.equals(template.versionId(), node.templateVersionId) && template.kind() == node.kind
   && (node.kind == TaskTree.Kind.VEHICLE || Objects.equals(template.regulation(), node.regulationId));
 }

 public ExportFile export(String taskId, String nodeId, ExportRequest request, Actor actor) {
  var node = completed(taskId, nodeId, actor);
  var template = load(request.templateId(), actor, false);
  TaskTree.require(matches(template.view(), node), "Export template does not match the subtask");
  boolean pdf = "pdf".equals(request.format());
  if (!pdf && !"docx".equals(request.format())) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose DOCX or PDF");
  Map<String, Object> values;
  try { values = json.readValue(node.valuesJson, new TypeReference<>() {}); }
  catch (JsonProcessingException error) { throw new IllegalStateException("Saved task data is invalid", error); }
  byte[] word = renderer.render(template.document(), node.templateSnapshot, values);
  String name = template.view().name().replaceAll("[\\p{Cntrl}/\\\\:*?\"<>|]", "_");
  return pdf
   ? new ExportFile(name + ".pdf", "application/pdf", renderer.pdf(word))
   : new ExportFile(name + ".docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", word);
 }
}
