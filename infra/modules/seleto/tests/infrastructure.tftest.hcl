mock_provider "aws" {
  mock_resource "aws_db_instance" {
    defaults = {
      master_user_secret = [{ secret_arn = "arn:aws:secretsmanager:us-east-1:000000000000:secret:rds-master", kms_key_id = "", secret_status = "active" }]
    }
  }

  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::000000000000:role/mock" }
  }

  mock_resource "aws_lb" {
    defaults = { arn = "arn:aws:elasticloadbalancing:us-east-1:000000000000:loadbalancer/app/mock/1" }
  }

  mock_resource "aws_lb_target_group" {
    defaults = { arn = "arn:aws:elasticloadbalancing:us-east-1:000000000000:targetgroup/mock/1" }
  }

  mock_resource "aws_sqs_queue" {
    defaults = { arn = "arn:aws:sqs:us-east-1:000000000000:mock" }
  }

  mock_resource "aws_ecr_repository" {
    defaults = { arn = "arn:aws:ecr:us-east-1:000000000000:repository/mock" }
  }

  mock_resource "aws_cloudwatch_log_group" {
    defaults = { arn = "arn:aws:logs:us-east-1:000000000000:log-group:mock" }
  }

  mock_data "aws_region" {
    defaults = { region = "us-east-1" }
  }

  mock_data "aws_iam_policy_document" {
    defaults = { json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}" }
  }
}

variables {
  environment        = "staging"
  availability_zones = ["us-east-1a", "us-east-1b"]
  container_image    = "000000000000.dkr.ecr.us-east-1.amazonaws.com/seleto-api:1.0.0"
}

run "rds_is_private_and_encrypted" {
  command = plan

  assert {
    condition     = aws_db_instance.this.publicly_accessible == false
    error_message = "RDS must not be publicly accessible."
  }

  assert {
    condition     = aws_db_instance.this.storage_encrypted == true
    error_message = "RDS storage must be encrypted."
  }

  assert {
    condition     = aws_db_instance.this.manage_master_user_password == true
    error_message = "RDS master password must be managed by Secrets Manager."
  }

  assert {
    condition     = aws_db_instance.this.engine == "postgres" && startswith(aws_db_instance.this.engine_version, "16")
    error_message = "RDS must run PostgreSQL 16."
  }

  assert {
    condition     = aws_db_instance.this.deletion_protection == true
    error_message = "Deletion protection must default to on."
  }
}

run "subnets_match_availability_zones" {
  command = plan

  variables {
    availability_zones = ["us-east-1a", "us-east-1b", "us-east-1c"]
  }

  assert {
    condition     = length(aws_subnet.public) == 3 && length(aws_subnet.private) == 3
    error_message = "One public and one private subnet per availability zone."
  }

  assert {
    condition     = alltrue([for s in aws_subnet.private : s.map_public_ip_on_launch == false])
    error_message = "Private subnets must not assign public IPs."
  }
}

run "two_zone_default_has_two_subnets_each" {
  command = plan

  assert {
    condition     = length(aws_subnet.public) == 2 && length(aws_subnet.private) == 2
    error_message = "Expected 2 public and 2 private subnets for 2 zones."
  }
}

run "nat_gateway_is_optional" {
  command = plan

  variables {
    enable_nat_gateway = false
  }

  assert {
    condition     = length(aws_nat_gateway.this) == 0 && length(aws_route.private_nat) == 0
    error_message = "No NAT gateway or private default route when disabled."
  }
}

run "dlq_redrive_is_configured" {
  command = apply

  variables {
    queue_max_receive_count = 3
  }

  assert {
    condition     = jsondecode(aws_sqs_queue.notifications.redrive_policy).maxReceiveCount == 3
    error_message = "maxReceiveCount must follow the variable."
  }

  assert {
    condition     = jsondecode(aws_sqs_queue.notifications.redrive_policy).deadLetterTargetArn == aws_sqs_queue.notifications_dlq.arn
    error_message = "The main queue must redrive to the DLQ."
  }

  assert {
    condition     = jsondecode(aws_sqs_queue_redrive_allow_policy.notifications_dlq.redrive_allow_policy).sourceQueueArns == [aws_sqs_queue.notifications.arn]
    error_message = "Only the notifications queue may use the DLQ."
  }

  assert {
    condition     = aws_sqs_queue.notifications.sqs_managed_sse_enabled == true && aws_sqs_queue.notifications_dlq.sqs_managed_sse_enabled == true
    error_message = "Both queues must be encrypted."
  }
}

# Apply with a mocked provider: nothing is created, but computed IDs resolve so references can be compared.
run "security_groups_chain_alb_api_data" {
  command = apply

  assert {
    condition     = aws_vpc_security_group_ingress_rule.rds_from_api.referenced_security_group_id == aws_security_group.api.id
    error_message = "RDS must admit only the API security group."
  }

  assert {
    condition     = aws_vpc_security_group_ingress_rule.rds_from_api.cidr_ipv4 == null && aws_vpc_security_group_ingress_rule.rds_from_api.from_port == 5432
    error_message = "RDS ingress must be port 5432 with no CIDR source."
  }

  assert {
    condition     = aws_vpc_security_group_ingress_rule.redis_from_api.referenced_security_group_id == aws_security_group.api.id && aws_vpc_security_group_ingress_rule.redis_from_api.from_port == 6379
    error_message = "Redis must admit only the API security group on 6379."
  }

  assert {
    condition     = aws_vpc_security_group_ingress_rule.api_from_alb.referenced_security_group_id == aws_security_group.alb.id
    error_message = "The API must admit only the ALB security group."
  }

  assert {
    condition     = length(aws_security_group.rds.ingress) == 0 && length(aws_security_group.rds.egress) == 0
    error_message = "RDS group must have no inline rules and no egress."
  }
}

run "alb_health_check_path_is_configurable" {
  command = plan

  variables {
    health_check_path = "/healthz"
  }

  assert {
    condition     = aws_lb_target_group.api.health_check[0].path == "/healthz"
    error_message = "Health check path must come from the variable."
  }
}

run "default_health_check_path" {
  command = plan

  assert {
    condition     = aws_lb_target_group.api.health_check[0].path == "/api/v1/health"
    error_message = "Default health check path changed."
  }
}

run "api_tasks_are_private_fargate" {
  command = plan

  assert {
    condition     = aws_ecs_service.api.launch_type == "FARGATE" && aws_ecs_service.api.network_configuration[0].assign_public_ip == false
    error_message = "API tasks must run on Fargate without public IPs."
  }

  assert {
    condition     = aws_ecs_task_definition.api.cpu == "256" && aws_ecs_task_definition.api.memory == "512"
    error_message = "Default task size must be 0.25 vCPU / 512 MiB."
  }
}

run "redis_is_encrypted_at_rest" {
  command = plan

  assert {
    condition     = aws_elasticache_replication_group.this.at_rest_encryption_enabled == "true"
    error_message = "Redis must be encrypted at rest."
  }
}
