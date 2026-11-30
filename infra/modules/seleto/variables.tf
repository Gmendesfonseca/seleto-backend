variable "name" {
  description = "Name prefix applied to every resource."
  type        = string
  default     = "seleto"

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,18}[a-z0-9]$", var.name))
    error_message = "name must be 3-20 chars: lowercase letters, digits and hyphens, starting with a letter."
  }
}

variable "environment" {
  description = "Deployment environment, used in names and the Environment tag."
  type        = string

  validation {
    condition     = contains(["local", "staging", "production"], var.environment)
    error_message = "environment must be one of: local, staging, production."
  }
}

variable "vpc_cidr" {
  description = "CIDR block of the VPC. Subnets are carved out of it."
  type        = string
  default     = "10.20.0.0/16"

  validation {
    condition     = can(cidrhost(var.vpc_cidr, 0)) && tonumber(split("/", var.vpc_cidr)[1]) <= 20
    error_message = "vpc_cidr must be a valid CIDR with a prefix of /20 or larger."
  }
}

variable "availability_zones" {
  description = "Availability zones to spread subnets over. One public and one private subnet is created per zone."
  type        = list(string)

  validation {
    condition     = length(var.availability_zones) >= 2 && length(distinct(var.availability_zones)) == length(var.availability_zones)
    error_message = "availability_zones needs at least 2 distinct zones (the ALB and RDS subnet group require it)."
  }
}

variable "enable_nat_gateway" {
  description = "Create a single NAT gateway so private tasks can reach ECR, Secrets Manager and SQS. It is the largest fixed cost; see ADR 0002 for alternatives."
  type        = bool
  default     = true
}

variable "container_image" {
  description = "Full image reference for the API task, for example <account>.dkr.ecr.us-east-1.amazonaws.com/seleto-api:1.0.0."
  type        = string

  validation {
    condition     = length(var.container_image) > 0 && !endswith(var.container_image, ":latest")
    error_message = "container_image must be set and must not use the mutable :latest tag."
  }
}

variable "container_port" {
  description = "Port the NestJS API listens on (PORT)."
  type        = number
  default     = 5000

  validation {
    condition     = var.container_port >= 1024 && var.container_port <= 65535
    error_message = "container_port must be between 1024 and 65535."
  }
}

variable "health_check_path" {
  description = "HTTP path the ALB probes. Today /api/v1/health requires auth, so the target is reported unhealthy until a public probe route exists."
  type        = string
  default     = "/api/v1/health"

  validation {
    condition     = startswith(var.health_check_path, "/")
    error_message = "health_check_path must start with /."
  }
}

variable "task_cpu" {
  description = "Fargate task CPU units (256 = 0.25 vCPU)."
  type        = number
  default     = 256

  validation {
    condition     = contains([256, 512, 1024, 2048, 4096], var.task_cpu)
    error_message = "task_cpu must be one of 256, 512, 1024, 2048, 4096."
  }
}

variable "task_memory" {
  description = "Fargate task memory in MiB. Must be a valid pairing for task_cpu."
  type        = number
  default     = 512

  validation {
    condition     = var.task_memory >= 512 && var.task_memory <= 30720
    error_message = "task_memory must be between 512 and 30720 MiB."
  }
}

variable "desired_count" {
  description = "Number of API tasks. Use 0 to create the service without starting tasks."
  type        = number
  default     = 1

  validation {
    condition     = var.desired_count >= 0
    error_message = "desired_count cannot be negative."
  }
}

variable "api_environment" {
  description = "Extra plain environment variables for the API container."
  type        = map(string)
  default     = {}
}

variable "api_secrets" {
  description = "Extra container secrets, as environment variable name => Secrets Manager or SSM parameter ARN. The execution role is granted read access to exactly these."
  type        = map(string)
  default     = {}
}

variable "alb_ingress_cidrs" {
  description = "CIDR blocks allowed to reach the ALB on port 80."
  type        = list(string)
  default     = ["0.0.0.0/0"]

  validation {
    condition     = alltrue([for c in var.alb_ingress_cidrs : can(cidrhost(c, 0))])
    error_message = "Every entry of alb_ingress_cidrs must be a valid CIDR."
  }
}

variable "db_name" {
  description = "Name of the initial PostgreSQL database."
  type        = string
  default     = "seleto"
}

variable "db_username" {
  description = "Master username of the PostgreSQL instance. The password is generated and kept in Secrets Manager."
  type        = string
  default     = "seleto"
}

variable "db_instance_class" {
  description = "RDS instance class."
  type        = string
  default     = "db.t4g.micro"
}

variable "db_allocated_storage" {
  description = "RDS storage in GiB."
  type        = number
  default     = 20

  validation {
    condition     = var.db_allocated_storage >= 20
    error_message = "db_allocated_storage must be at least 20 GiB."
  }
}

variable "db_multi_az" {
  description = "Run a standby RDS instance in another zone."
  type        = bool
  default     = false
}

variable "db_backup_retention_days" {
  description = "Days to keep automated RDS backups."
  type        = number
  default     = 7

  validation {
    condition     = var.db_backup_retention_days >= 0 && var.db_backup_retention_days <= 35
    error_message = "db_backup_retention_days must be between 0 and 35."
  }
}

variable "db_deletion_protection" {
  description = "Block deletion of the RDS instance. Disable only for disposable environments."
  type        = bool
  default     = true
}

variable "db_skip_final_snapshot" {
  description = "Skip the final snapshot when the RDS instance is destroyed."
  type        = bool
  default     = false
}

variable "redis_node_type" {
  description = "ElastiCache node type."
  type        = string
  default     = "cache.t4g.micro"
}

variable "redis_engine_version" {
  description = "Redis engine version."
  type        = string
  default     = "7.1"
}

variable "queue_max_receive_count" {
  description = "Receives of a message before SQS moves it to the dead-letter queue."
  type        = number
  default     = 5

  validation {
    condition     = var.queue_max_receive_count >= 1 && var.queue_max_receive_count <= 100
    error_message = "queue_max_receive_count must be between 1 and 100."
  }
}

variable "log_retention_days" {
  description = "CloudWatch log retention in days."
  type        = number
  default     = 30

  validation {
    condition     = contains([1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365, 400, 545, 731, 1096, 1827, 2192, 2557, 2922, 3288, 3653], var.log_retention_days)
    error_message = "log_retention_days must be a retention value CloudWatch accepts (for example 7, 14, 30, 90, 365)."
  }
}

variable "ecr_force_delete" {
  description = "Delete the ECR repository even when it still holds images."
  type        = bool
  default     = false
}
