# Everything here talks to a local emulator. The keys are literal fake values.
provider "aws" {
  region     = "us-east-1"
  access_key = "test"
  secret_key = "test"

  skip_credentials_validation = true
  skip_metadata_api_check     = true
  skip_requesting_account_id  = true
  skip_region_validation      = true

  s3_use_path_style = true

  endpoints {
    ec2            = var.emulator_endpoint
    ecr            = var.emulator_endpoint
    ecs            = var.emulator_endpoint
    elasticache    = var.emulator_endpoint
    elbv2          = var.emulator_endpoint
    iam            = var.emulator_endpoint
    cloudwatchlogs = var.emulator_endpoint
    rds            = var.emulator_endpoint
    secretsmanager = var.emulator_endpoint
    sqs            = var.emulator_endpoint
    sts            = var.emulator_endpoint
  }

  default_tags {
    tags = {
      Project     = "seleto"
      Environment = "local"
      ManagedBy   = "terraform"
    }
  }
}

module "seleto" {
  source = "../../modules/seleto"

  environment        = "local"
  availability_zones = ["us-east-1a", "us-east-1b"]
  container_image    = "seleto-api:local"
  desired_count      = var.desired_count

  # Disposable environment: allow clean teardown.
  db_deletion_protection   = false
  db_skip_final_snapshot   = true
  db_backup_retention_days = 0
  ecr_force_delete         = true
  log_retention_days       = 7
}
