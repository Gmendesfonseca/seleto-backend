output "vpc_id" {
  description = "ID of the VPC."
  value       = aws_vpc.this.id
}

output "public_subnet_ids" {
  description = "IDs of the public subnets, one per availability zone."
  value       = aws_subnet.public[*].id
}

output "private_subnet_ids" {
  description = "IDs of the private subnets, one per availability zone."
  value       = aws_subnet.private[*].id
}

output "alb_dns_name" {
  description = "DNS name of the load balancer in front of the API."
  value       = aws_lb.this.dns_name
}

output "ecr_repository_url" {
  description = "URL to push the API image to."
  value       = aws_ecr_repository.api.repository_url
}

output "ecs_cluster_name" {
  description = "Name of the ECS cluster."
  value       = aws_ecs_cluster.this.name
}

output "ecs_service_name" {
  description = "Name of the API ECS service."
  value       = aws_ecs_service.api.name
}

output "db_endpoint" {
  description = "PostgreSQL endpoint (host:port)."
  value       = aws_db_instance.this.endpoint
}

output "db_master_secret_arn" {
  description = "Secrets Manager ARN holding the generated RDS master credentials."
  value       = aws_db_instance.this.master_user_secret[0].secret_arn
}

output "redis_endpoint" {
  description = "Primary endpoint of the Redis replication group."
  value       = aws_elasticache_replication_group.this.primary_endpoint_address
}

output "notifications_queue_url" {
  description = "URL of the notifications queue."
  value       = aws_sqs_queue.notifications.url
}

output "notifications_dlq_url" {
  description = "URL of the notifications dead-letter queue."
  value       = aws_sqs_queue.notifications_dlq.url
}

output "log_group_name" {
  description = "CloudWatch log group of the API."
  value       = aws_cloudwatch_log_group.api.name
}

output "security_group_ids" {
  description = "Security group IDs by tier."
  value = {
    alb   = aws_security_group.alb.id
    api   = aws_security_group.api.id
    rds   = aws_security_group.rds.id
    redis = aws_security_group.redis.id
  }
}
