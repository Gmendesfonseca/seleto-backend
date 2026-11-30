variable "emulator_endpoint" {
  description = "Base URL of the local AWS emulator (Floci)."
  type        = string
  default     = "http://127.0.0.1:4566"
}

variable "desired_count" {
  description = "API tasks to run. 0 keeps the ECS service without starting containers."
  type        = number
  default     = 0
}
