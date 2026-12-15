package com.metritag.hmg;

import java.nio.charset.StandardCharsets;
import java.util.List;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1")
public class ExportTemplateController {
 private final ExportTemplateService service;
 public ExportTemplateController(ExportTemplateService service) { this.service = service; }

 @GetMapping("/export-templates")
 public List<ExportTemplateService.Template> templates(Authentication auth) {
  return service.list(Actor.from(auth));
 }

 @PostMapping(value="/export-templates", consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
 public ExportTemplateService.Template save(@RequestParam(required=false) String id, @RequestParam String name,
  @RequestParam String versionId, @RequestParam(required=false) MultipartFile document,
  @RequestParam(defaultValue="false") boolean removeDocument, @RequestParam(required=false) String reviewer,
  @RequestParam(required=false) Boolean submit, Authentication auth) {
  return service.save(id, name, versionId, document, removeDocument, reviewer, submit != null ? submit : reviewer != null, Actor.from(auth));
 }

 record Action(String action, String opinion) {}

 @GetMapping("/export-templates/reviewers")
 public List<String> reviewers(Authentication auth) {
  return service.reviewers(Actor.from(auth));
 }

 @PostMapping("/export-templates/{id}/actions")
 public ExportTemplateService.Template transition(@PathVariable String id, @RequestBody Action action, Authentication auth) {
  return service.transition(id, action.action(), action.opinion(), Actor.from(auth));
 }

 @DeleteMapping("/export-templates/{id}")
 public ResponseEntity<Void> delete(@PathVariable String id, Authentication auth) {
  service.delete(id, Actor.from(auth));
  return ResponseEntity.noContent().build();
 }

 @GetMapping("/export-templates/{id}/document")
 public ResponseEntity<byte[]> document(@PathVariable String id, Authentication auth) {
  return ResponseEntity.ok().contentType(MediaType.parseMediaType(
   "application/vnd.openxmlformats-officedocument.wordprocessingml.document"))
   .body(service.document(id, Actor.from(auth)));
 }

 @GetMapping("/tasks/{taskId}/nodes/{nodeId}/export-templates")
 public List<ExportTemplateService.Template> eligible(@PathVariable String taskId, @PathVariable String nodeId, Authentication auth) {
  return service.eligible(taskId, nodeId, Actor.from(auth));
 }

 @PostMapping("/tasks/{taskId}/nodes/{nodeId}/export")
 public ResponseEntity<byte[]> export(@PathVariable String taskId, @PathVariable String nodeId,
  @RequestBody ExportTemplateService.ExportRequest request, Authentication auth) {
  var file = service.export(taskId, nodeId, request, Actor.from(auth));
  return ResponseEntity.ok().contentType(MediaType.parseMediaType(file.contentType()))
   .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
    .filename(file.fileName(), StandardCharsets.UTF_8).build().toString())
   .body(file.bytes());
 }
}
