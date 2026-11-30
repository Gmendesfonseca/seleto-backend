# 0002. Terraform for the backend, validated against a local AWS emulator

Status: accepted (2026-11-29)

## Context

The backend (NestJS API, Postgres, Redis, and soon a notifications queue) had no infrastructure definition. The project is a portfolio piece with a hard rule: no real cloud spend and no real credentials. A reviewer should still be able to clone the repo, run one command and see that the infrastructure code is real, not a diagram.

## Decision

- Infrastructure lives in `infra/`. `infra/modules/seleto` is a reusable module (VPC with public and private subnets in 2 zones, ALB, ECS Fargate service, ECR, RDS PostgreSQL 16, ElastiCache Redis, SQS queue with a DLQ, CloudWatch logs, scoped IAM roles). `infra/envs/local` is a root module that points the AWS provider at an emulator.
- The emulator is Floci (`floci/floci`, MIT, no account or token), pinned to `2.4.0`. It implements the control planes of every service in the module, and backs RDS, ElastiCache and ECR with real Docker containers (`postgres:16-alpine`, Valkey, `registry:2`). The whole module applies and destroys cleanly against it, so `apply` is the primary validation, not just `plan`.
- Security properties (RDS private and encrypted, security group chain, DLQ redrive, subnet count, variable validation) are asserted by `terraform test` with `mock_provider "aws"`, which needs no emulator and runs in CI in seconds.
- Provider is pinned (`aws = 6.73.0` in the root, `~> 6.73` in the module) and `.terraform.lock.hcl` is committed for `envs/local`.
- The ALB health check path is a variable. Its default `/api/v1/health` currently requires authentication, so a real deployment would see unhealthy targets until a public probe route exists (see Consequences).

## Alternatives

- Real apply to an AWS account. Rejected: it breaks the no-spend, no-credentials rule, and a portfolio repo cannot hand a reviewer an account.
- LocalStack community. The brief records that ECS, RDS and ElastiCache are Pro-only there; I did not verify this, because Floci already covers every service. It would remain the fallback for services Floci lacks.
- AWS CDK or Pulumi. Both can target an emulator as well, but they add a language runtime and a state or synthesis step for no gain at this size. Terraform HCL is the lowest common denominator for infrastructure reviewers, and `terraform test` with mock providers covers what a unit test would cover in CDK.

## Consequences

- Floci validates the AWS API contract of our resources, not AWS behaviour. Security groups are stored but do not filter traffic (an opt-in enforcement flag exists), IAM policies are not enforced, the ALB does not route real traffic, and ECS tasks were not started locally (`desired_count = 0`, because the image `seleto-api` is not pushed anywhere). Those parts are proven by plan-time assertions only.
- Floci reports `referenced_security_group_id` as `<account>/<sg-id>`, so a second `plan` after apply shows 6 in-place updates on security group rules. This is an emulator quirk; real AWS returns the bare id.
- The default health path needs a public, unauthenticated route (or a lightweight `/health` that skips the auth guard) before the ALB marks tasks healthy. Threat model note: if the route stays authenticated, the ECS service will keep cycling tasks.
- The ALB listens on HTTP only. TLS (ACM certificate and HTTPS listener) is a follow-up that needs a domain.
- Redis in-transit encryption is off because the API does not use TLS to Redis yet.
- Running Floci means mounting the Docker socket into it, which gives it control of the host Docker daemon. Use it on a developer machine you trust.
- The cost table below is a hand-made estimate; nothing was deployed.

## Cost estimate

Monthly, us-east-1, on-demand, smallest sensible sizes, 730 hours per month. Prices come from the public AWS pricing pages as of my knowledge; they were not checked live and may have changed. Treat the total as order of magnitude.

| Item | Basis | USD per month |
| --- | --- | --- |
| ECS Fargate, 1 task 0.25 vCPU / 0.5 GB | 0.25 x $0.04048 + 0.5 x $0.004445 per hour | 9.01 |
| RDS PostgreSQL db.t4g.micro, single-AZ | $0.016 per hour | 11.68 |
| RDS gp3 storage, 20 GB | $0.115 per GB | 2.30 |
| ElastiCache cache.t4g.micro, 1 node | $0.016 per hour | 11.68 |
| Application Load Balancer | $0.0225 per hour plus about 1 LCU at $0.008 per hour | 22.27 |
| NAT gateway | $0.045 per hour plus about 10 GB at $0.045 | 33.30 |
| Public IPv4 addresses (1 NAT, 2 ALB) | 3 x $0.005 per hour | 10.95 |
| CloudWatch Logs (about 1 GB), ECR (about 1 GB), Secrets Manager (1 secret) | small | 1.00 |
| SQS (queue and DLQ) | within the free tier of 1M requests | 0.00 |
| **Total** | | **about 102** |

The NAT gateway is the largest single line (about $33, or $37 with its public IPv4), more than the compute it serves. Ways to cut it:

- Run the tasks in the public subnets with a public IP and keep the API security group closed to everything except the ALB. This removes the NAT and the cost of its address, for roughly $69 per month in total. The trade-off is that tasks have public addresses, although they stay unreachable from the internet.
- Replace the NAT with VPC endpoints. A gateway endpoint for S3 is free, but ECR (two endpoints), CloudWatch Logs, Secrets Manager and SQS are interface endpoints at about $0.01 per hour per zone each, about $36 per zone for five. At this size that is not cheaper than the NAT; it pays off only with heavy NAT data processing or when traffic must not leave the AWS network.
- Set `enable_nat_gateway = false` in the module to drop the NAT. The tasks then need the public-subnet change above, which is not wired in yet.
