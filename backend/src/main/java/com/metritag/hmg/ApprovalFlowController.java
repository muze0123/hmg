package com.metritag.hmg;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

/** Tenant-scoped bridge. All workflow decisions remain authoritative in OpenData. */
@RestController
@RequestMapping("/api/v1/approval-flows/{formCode}/{objectId}")
public class ApprovalFlowController {
 private final ApprovalFlowService service;
 public ApprovalFlowController(ApprovalFlowService service) { this.service = service; }
 public record Submit(@NotBlank @Size(max=128) String requestId, JsonNode context) {}
 public record Action(@NotNull @Min(0) Long revision, @Size(max=128) String requestId,
                      @Size(max=200) String taskId, @NotBlank String action,
                      @Size(max=200) String comment, @Size(max=255) String target,
                      @Size(max=200) String nodeId) {}
 @GetMapping
 public ApprovalFlowService.FlowView get(@PathVariable String formCode, @PathVariable String objectId, Authentication auth) {
  return service.get(formCode, objectId, Actor.from(auth));
 }
 @PostMapping("/submit")
 public ApprovalFlowService.FlowView submit(@PathVariable String formCode, @PathVariable String objectId,
                                            @Valid @RequestBody Submit input, Authentication auth) {
  return service.submit(formCode, objectId, input.requestId(), input.context(), Actor.from(auth));
 }
 @PostMapping("/actions")
 public ApprovalFlowService.FlowView action(@PathVariable String formCode, @PathVariable String objectId,
                                           @Valid @RequestBody Action input, Authentication auth) {
  return service.action(formCode, objectId, input, Actor.from(auth));
 }
}
