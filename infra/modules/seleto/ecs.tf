data "aws_region" "current" {}

resource "aws_ecs_cluster" "this" {
  name = local.prefix

  setting {
    name  = "containerInsights"
    value = "disabled"
  }
}

locals {
  db_secret_arn = aws_db_instance.this.master_user_secret[0].secret_arn

  container_environment = merge(
    {
      NODE_ENV      = "production"
      PORT          = tostring(var.container_port)
      DB_HOST       = aws_db_instance.this.address
      DB_PORT       = tostring(aws_db_instance.this.port)
      DB_DATABASE   = var.db_name
      REDIS_HOST    = aws_elasticache_replication_group.this.primary_endpoint_address
      REDIS_PORT    = "6379"
      SQS_QUEUE_URL = aws_sqs_queue.notifications.url
      SQS_DLQ_URL   = aws_sqs_queue.notifications_dlq.url
      AWS_REGION    = data.aws_region.current.region
    },
    var.api_environment,
  )

  container_secrets = merge(
    {
      DB_USERNAME = "${local.db_secret_arn}:username::"
      DB_PASSWORD = "${local.db_secret_arn}:password::"
    },
    var.api_secrets,
  )
}

resource "aws_ecs_task_definition" "api" {
  family                   = "${local.prefix}-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.task_cpu
  memory                   = var.task_memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  container_definitions = jsonencode([{
    name      = "api"
    image     = var.container_image
    essential = true

    portMappings = [{ containerPort = var.container_port, protocol = "tcp" }]

    environment = [for k, v in local.container_environment : { name = k, value = v }]
    secrets     = [for k, v in local.container_secrets : { name = k, valueFrom = v }]

    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.api.name
        awslogs-region        = data.aws_region.current.region
        awslogs-stream-prefix = "api"
      }
    }
  }])
}

resource "aws_ecs_service" "api" {
  name            = "api"
  cluster         = aws_ecs_cluster.this.id
  task_definition = aws_ecs_task_definition.api.arn
  desired_count   = var.desired_count
  launch_type     = "FARGATE"

  network_configuration {
    subnets          = aws_subnet.private[*].id
    security_groups  = [aws_security_group.api.id]
    assign_public_ip = false
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name   = "api"
    container_port   = var.container_port
  }

  depends_on = [aws_lb_listener.http]
}
