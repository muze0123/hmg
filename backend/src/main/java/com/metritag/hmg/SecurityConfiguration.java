package com.metritag.hmg;
import java.util.List;
import org.springframework.context.annotation.*;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.core.userdetails.*;
import org.springframework.security.provisioning.InMemoryUserDetailsManager;
@Configuration
public class SecurityConfiguration {
 static final List<String> DEV_ACCOUNTS = List.of("a.executor", "a.reviewer", "b.executor");
 @Bean @Profile("!dev")
 SecurityFilterChain production(HttpSecurity http) throws Exception {
  return http.csrf(c -> c.disable()).sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
   .authorizeHttpRequests(a -> a.anyRequest().authenticated()).oauth2ResourceServer(o -> o.jwt(j -> {})).build();
 }
 @Bean @Profile("dev")
 SecurityFilterChain development(HttpSecurity http) throws Exception {
  return http.csrf(c -> c.disable()).sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
   .authorizeHttpRequests(a -> a.anyRequest().authenticated()).httpBasic(b -> {}).build();
 }
 @Bean @Profile("dev")
 UserDetailsService developmentUsers() {
  return new InMemoryUserDetailsManager(DEV_ACCOUNTS.stream()
   .map(account -> User.withUsername(account).password("{noop}development-only").roles("DEV").build())
   .toList());
 }
}
