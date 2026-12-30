package com.metritag.hmg;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.HashSet;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

public record TemplateSchema(
 @NotBlank @Size(max=100) String templateId,
 @NotBlank @Size(max=50) String revision,
 @NotBlank @Size(max=200) String name,
 @NotNull TaskTree.Kind kind,
 String regulationId,
 @NotEmpty @Size(max=500) List<@NotNull @Valid Field> fields,
 Map<TaskTree.Kind, String> referenceVersions
) {
 public TemplateSchema(String templateId, String revision, String name, TaskTree.Kind kind,
                       String regulationId, List<Field> fields) {
  this(templateId, revision, name, kind, regulationId, fields, Map.of());
 }
 public TemplateSchema {
  referenceVersions = referenceVersions == null ? Map.of() : Map.copyOf(referenceVersions);
 }
 public enum Format { TEXT, NUMBER, ORDERED, RICH, TABLE }
 public record Field(@NotBlank @Size(max=100) String id, @NotBlank @Size(max=2000) String label,
  @NotNull Format format, boolean required, BigDecimal minimum, BigDecimal maximum,
  @Min(1) @Max(100000) Integer maxLength, @Size(max=50) List<@Valid Column> columns) {}
 public record Column(@NotBlank String id, @NotBlank String label, @NotNull Format format, boolean required) {}
 public void checkDefinition() {
  TaskTree.require(kind == TaskTree.Kind.VEHICLE || regulationId != null && !regulationId.isBlank(), "Regulation is required for this template kind");
  Set<TaskTree.Kind> allowed = switch (kind) {
   case VEHICLE -> Set.of();
   case TECHNICAL -> Set.of(TaskTree.Kind.VEHICLE);
   case TESTING -> Set.of(TaskTree.Kind.TECHNICAL);
   case REPORT -> Set.of(TaskTree.Kind.TECHNICAL, TaskTree.Kind.TESTING);
   case CERTIFICATE -> Set.of(TaskTree.Kind.TECHNICAL, TaskTree.Kind.REPORT);
  };
  for (var reference : referenceVersions.entrySet()) {
   TaskTree.require(allowed.contains(reference.getKey()), "Invalid template reference kind");
   TaskTree.require(reference.getValue() != null && !reference.getValue().isBlank(), "Reference version is required");
  }
  Set<String> ids = new HashSet<>();
  for (Field field : fields) {
   TaskTree.require(ids.add(field.id()), "Duplicate field ID");
   TaskTree.require(field.minimum() == null || field.maximum() == null || field.minimum().compareTo(field.maximum()) <= 0, "Invalid numeric bounds");
   if (field.format() == Format.TABLE) {
    TaskTree.require(field.columns() != null && !field.columns().isEmpty(), "Table columns are required");
    Set<String> columns = new HashSet<>();
    for (Column column : field.columns()) {
     TaskTree.require(column != null && columns.add(column.id()), "Duplicate or null table column");
     TaskTree.require(column.format() == Format.TEXT || column.format() == Format.NUMBER, "Table columns support TEXT or NUMBER");
    }
   } else TaskTree.require(field.columns() == null || field.columns().isEmpty(), "Only table fields have columns");
  }
 }
}
