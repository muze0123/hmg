package com.metritag.hmg;
import org.junit.jupiter.api.Test;
import java.util.*;
import static org.assertj.core.api.Assertions.*;
import static com.metritag.hmg.TaskTree.*;
class ExecutionDependencyTest {
 Node node(Level level, Kind kind) {
  var n=new Node();n.level=level;n.kind=kind;n.executor="executor";n.reviewers=new ArrayList<>(List.of("reviewer"));n.state=State.ACTIVE;return n;
 }
 TemplateSchema schema(Kind kind, Map<Kind,String> refs) { return new TemplateSchema(kind.name(),"1",kind.name(),kind,"R1",List.of(new TemplateSchema.Field("value","Value",TemplateSchema.Format.TEXT,false,null,null,null,null)),refs); }
 @Test void reworkPreservesHistoryAndInvalidatesDependentApprovals() {
  var tree=new TaskTree();tree.id="P1";tree.root=node(Level.MAIN,null);
  var techSection=node(Level.SECTION,Kind.TECHNICAL);techSection.state=State.REJECTED;techSection.reworkRequired=true;
  var testSection=node(Level.SECTION,Kind.TESTING);testSection.state=State.COMPLETED;
  var source=node(Level.SUBTASK,Kind.TECHNICAL);source.templateVersionId="TECH-V1";source.regulationId="R1";source.state=State.COMPLETED;source.valuesJson="{\"value\":\"keep\"}";
  var target=node(Level.SUBTASK,Kind.TESTING);target.templateSnapshot=schema(Kind.TESTING,Map.of(Kind.TECHNICAL,"TECH-V1"));target.state=State.COMPLETED;target.regulationId="R1";
  techSection.children.add(source);testSection.children.add(target);tree.root.children.addAll(List.of(techSection,testSection));tree.record(source,"APPROVE","reviewer","old approval");
  tree.submit(techSection,"executor");
  assertThat(source.state).isEqualTo(State.ACTIVE);assertThat(target.state).isEqualTo(State.ACTIVE);assertThat(source.approvalRound).isEqualTo(2);assertThat(target.approvalRound).isEqualTo(2);
  assertThat(source.valuesJson).contains("keep");assertThat(tree.history).anyMatch(e->e.comment().equals("old approval"));
  assertThatThrownBy(()->tree.submit(target,"executor")).isInstanceOf(BusinessException.class);
  source.state=State.COMPLETED;assertThatCode(()->tree.submit(target,"executor")).doesNotThrowAnyException();
 }
 @Test void sourceMatchingRejectsWrongVersionOrLaw() {
  var tree=new TaskTree();tree.root=node(Level.MAIN,null);var section=node(Level.SECTION,Kind.TESTING);tree.root.children.add(section);
  var source=node(Level.SUBTASK,Kind.TECHNICAL);source.templateVersionId="V2";source.regulationId="R1";source.state=State.COMPLETED;
  var target=node(Level.SUBTASK,Kind.TESTING);target.templateSnapshot=schema(Kind.TESTING,Map.of(Kind.TECHNICAL,"V1"));target.regulationId="R1";section.children.addAll(List.of(source,target));
  assertThatThrownBy(()->tree.requireDependencies(target)).isInstanceOf(BusinessException.class);source.templateVersionId="V1";source.regulationId="R2";
  assertThatThrownBy(()->tree.requireDependencies(target)).isInstanceOf(BusinessException.class);source.regulationId="R1";
  assertThatCode(()->tree.requireDependencies(target)).doesNotThrowAnyException();
 }
 @Test void allReviewingChildrenDoNotCountAsApproved() {
  assertThat(aggregateStatus(List.of(FrontendStatus.REVIEWING,FrontendStatus.REVIEWING))).isEqualTo(FrontendStatus.ACTIVE);
 }
 @Test void newRoundUsesDifferentCallbackIdentifier() {
  var tree=new TaskTree();tree.id="P1";tree.workflowVersion="wf1";tree.root=node(Level.MAIN,null);var n=node(Level.SUBTASK,Kind.TESTING);tree.root.children.add(n);n.workflowInstanceId="instance";
  tree.submit(n,"executor");String previous=n.approvalId;tree.withdraw(n,"executor");n.approvalRound++;tree.submit(n,"executor");
  assertThat(n.approvalId).isNotEqualTo(previous);assertThat(tree.matchesCallback(n,"instance",previous,"wf1")).isFalse();
 }
}
