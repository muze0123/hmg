package com.metritag.hmg;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.core.env.Environment;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import java.util.*;
@Service
public class TemplateService {
 private final TemplateRepository repository;
 private final ObjectMapper json;
 private final TaskRepository tasks;
 private final Environment environment;
 public record View(String id, boolean published, TemplateSchema schema, boolean disabled) {}
 public TemplateService(TemplateRepository repository, ObjectMapper json, Environment environment, TaskRepository tasks) {
  this.repository=repository; this.json=json; this.environment=environment; this.tasks=tasks;
 }
 public List<View> list(Actor actor) { return repository.findByTenantIdOrderByTemplateIdAscRevisionAsc(actor.tenant()).stream().map(this::view).toList(); }
 private TemplateVersion load(String id, Actor actor) {
  return repository.findByIdAndTenantId(id,actor.tenant()).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
 }
 public View get(String id, Actor actor) { return view(load(id,actor)); }
 private View view(TemplateVersion row) {
  try { return new View(row.id,row.published,json.readValue(row.schemaJson,TemplateSchema.class),row.disabled); }
  catch (JsonProcessingException e) { throw new IllegalStateException(e); }
 }
 private void authorizeWrite() {
  if (!environment.matchesProfiles("dev")) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"Platform template permissions are not connected");
 }
 @Transactional public View create(TemplateSchema schema, Actor actor) {
  authorizeWrite(); schema.checkDefinition();
  for (var reference : schema.referenceVersions().entrySet().stream().sorted(Map.Entry.comparingByKey()).toList())
   bind(reference.getValue(), reference.getKey(), schema.regulationId(), actor);
  TemplateVersion row=new TemplateVersion(); row.id=UUID.randomUUID().toString(); row.tenantId=actor.tenant();
  row.templateId=schema.templateId(); row.revision=schema.revision();
  try { row.schemaJson=json.writeValueAsString(schema); } catch (JsonProcessingException e) { throw new IllegalStateException(e); }
  return view(repository.saveAndFlush(row));
 }
 @Transactional public View publish(String id, Actor actor) {
  authorizeWrite(); var row=locked(id,actor); for (var reference : view(row).schema().referenceVersions().entrySet().stream().sorted(Map.Entry.comparingByKey()).toList()) bind(reference.getValue(),reference.getKey(),view(row).schema().regulationId(),actor); row.published=true; return view(repository.saveAndFlush(row));
 }
 @Transactional public TemplateSchema bind(String id, TaskTree.Kind kind, String regulation, Actor actor) {
  var row=locked(id,actor); TaskTree.require(!row.disabled,"Template version is disabled"); TaskTree.require(row.published,"Template version must be published"); var schema=view(row).schema();
  TaskTree.require(schema.kind()==kind,"Template kind does not match task");
  if (kind != TaskTree.Kind.VEHICLE) TaskTree.require(Objects.equals(schema.regulationId(),regulation),"Template regulation does not match task");
  return schema;
 }
 private TemplateVersion locked(String id, Actor actor) {
  return repository.lockByIdAndTenantId(id,actor.tenant()).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
 }
 @Transactional public View availability(String id, boolean enabled, Actor actor) {
  authorizeWrite(); var row=locked(id,actor);
  TaskTree.require(row.published,"Only approved template versions can be disabled or enabled");
  row.disabled=!enabled; return view(repository.saveAndFlush(row));
 }
 @Transactional public void delete(String id, Actor actor) {
  authorizeWrite(); var row=locked(id,actor);
  TaskTree.require(!row.published,"Approved versions cannot be deleted; disable them instead");
  var versions=repository.findByTenantIdOrderByTemplateIdAscRevisionAsc(actor.tenant());
  TaskTree.require(versions.stream().noneMatch(other -> view(other).schema().referenceVersions().containsValue(id)),"Template version is referenced");
  TaskTree.require(versions.stream().noneMatch(other -> !other.id.equals(id) && other.templateId.equals(row.templateId)),"Template has version history");
  for (var task : tasks.findByTenantIdOrderByIdAsc(actor.tenant())) {
   try {
    TaskTree tree=json.readValue(task.payload,TaskTree.class);
    TaskTree.require(tree.allNodes().stream().noneMatch(node -> id.equals(node.templateVersionId)
     || node.templateSnapshot != null && node.templateSnapshot.referenceVersions().containsValue(id)),"Template version is used by a task");
   } catch (JsonProcessingException e) { throw new IllegalStateException(e); }
  }
  repository.delete(row); repository.flush();
 }

}
