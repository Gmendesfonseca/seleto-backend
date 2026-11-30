output "alb_dns_name" {
  value = module.seleto.alb_dns_name
}

output "ecr_repository_url" {
  value = module.seleto.ecr_repository_url
}

output "db_endpoint" {
  value = module.seleto.db_endpoint
}

output "redis_endpoint" {
  value = module.seleto.redis_endpoint
}

output "notifications_queue_url" {
  value = module.seleto.notifications_queue_url
}

output "notifications_dlq_url" {
  value = module.seleto.notifications_dlq_url
}
