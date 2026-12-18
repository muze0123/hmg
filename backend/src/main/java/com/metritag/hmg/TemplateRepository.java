package com.metritag.hmg;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
import java.util.Optional;
public interface TemplateRepository extends JpaRepository<TemplateVersion, String> {
 @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
 @org.springframework.data.jpa.repository.Query("select t from TemplateVersion t where t.id = :id and t.tenantId = :tenant")
 Optional<TemplateVersion> lockByIdAndTenantId(@org.springframework.data.repository.query.Param("id") String id, @org.springframework.data.repository.query.Param("tenant") String tenant);
 Optional<TemplateVersion> findByIdAndTenantId(String id, String tenant);
 List<TemplateVersion> findByTenantIdOrderByTemplateIdAscRevisionAsc(String tenant);
}
