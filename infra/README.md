# Infrastructure (Terraform)

Terraform for the Seleto backend. Nothing here touches a real cloud: the `local` environment points the AWS provider at a local emulator ([Floci](https://github.com/floci-io/floci)) with fake `test` credentials. Rationale, alternatives and a monthly cost estimate for a real deployment are in [ADR 0002](../docs/adr/0002-terraform-emulator.md).

## What it provisions

`modules/seleto` creates:

- VPC with public and private subnets in two availability zones (optional NAT gateway)
- Application Load Balancer, ECS Fargate cluster, task definition and service, ECR repository
- RDS PostgreSQL 16 (private, encrypted, master password in Secrets Manager)
- ElastiCache Redis (encrypted at rest)
- SQS notifications queue with a dead-letter queue and redrive policy
- CloudWatch log group, scoped IAM roles, and a security group chain ALB -> API -> data

`envs/local` instantiates the module against the emulator.

## Commands

Requires Terraform 1.9 or newer.

```sh
terraform fmt -check -recursive infra

# Validate (no emulator needed)
terraform -chdir=infra/modules/seleto init -backend=false
terraform -chdir=infra/modules/seleto validate

# Tests: mock provider and plan-only, no emulator needed
terraform -chdir=infra/modules/seleto test
```

Apply against the emulator. It needs Docker, and Floci mounts the Docker socket to start the Postgres, Valkey and registry containers behind RDS, ElastiCache and ECR:

```sh
docker run -d --name seleto-tf-floci -p 4566:4566 \
  -v /var/run/docker.sock:/var/run/docker.sock floci/floci:2.4.0

cd infra/envs/local
terraform init
AWS_ACCESS_KEY_ID=test AWS_SECRET_ACCESS_KEY=test terraform apply
AWS_ACCESS_KEY_ID=test AWS_SECRET_ACCESS_KEY=test terraform destroy
```

The endpoint defaults to `http://127.0.0.1:4566`. If another emulator already owns that port, map a different host port (for example `-p 4577:4566`) and pass `-var emulator_endpoint=http://127.0.0.1:4577` to apply and destroy; otherwise the apply silently lands in the wrong emulator.

State, `.terraform/` and plans are git-ignored.

## Known gaps

- The emulator checks the AWS API contract, not AWS behaviour: security groups and IAM are not enforced and the ALB does not route traffic. Those properties are covered by plan-time assertions in `terraform test`.
- ECS runs with `desired_count = 0` locally because no `seleto-api` image is pushed.
- After an apply, a second `plan` on the emulator shows in-place updates on security group rules (the emulator returns a prefixed group id). Real AWS does not.
- The default health check path requires authentication, so a real deployment needs a public probe route first.
- The ALB is HTTP only, and Redis in-transit encryption is off.
