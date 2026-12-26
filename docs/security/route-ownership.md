# Route ownership inventory

Every controller route, who may call it and how it behaved before ownership was enforced. Paths are
listed without the global prefix (`/api/v1`). The e2e suite reads this table:
`test/security/route-inventory.e2e-spec.ts` fails when a route is missing here or a row has no route,
and `test/security/idor.e2e-spec.ts` fails when a protected row lacks its cases.

## Callers and answers

The token carries the user id (`sub`), the profile id (`profileId`: person or company id) and, only for
company accounts, `companyId`.

- Another company's or user's resource addressed by its own id: **404**, so its existence is not disclosed.
- A path id that is the account itself (`/users/:id`, `/persons/:id`, `/applicants/:applicantId`): **403**.
  `/companies/:id` answers **404**, like the other company-scoped routes.
- A company-only route called by a person: **403**.
- A list returns only what belongs to the caller; a filter naming someone else is overridden.

## Access classes

| Class | Meaning | Required e2e cases |
| --- | --- | --- |
| `public` | no token | none |
| `session` | acts on the caller's own session | none |
| `open` | any signed-in caller, no tenant data | none |
| `inert` | unwired role code; see below | none |
| `owner` | only the owner of the addressed resource | a refusal (403 or 404) and a success |
| `company` | company accounts only, no other tenant's data | a refusal (403) and a success |
| `scoped` | answers with the caller's own data only | two different callers |

## Routes

| Route | Class | Who may call it now | Behaviour before |
| --- | --- | --- | --- |
| `POST /auth/signin` | public | anyone | same |
| `POST /auth/signup` | public | anyone | same |
| `PATCH /auth/password` | public | anyone holding a secret | same |
| `PATCH /auth/forgot-password` | public | anyone | same |
| `PATCH /auth/reset-password` | public | anyone holding a secret | same |
| `PATCH /auth/confirm-email` | public | anyone holding the key mailed to the new address | new |
| `POST /auth/refresh` | public | anyone holding a refresh token | same |
| `POST /auth/logout` | session | the signed-in user | same |
| `GET /health` | public | anyone; answers only `{status}` | signed-in callers, with indicator details |
| `GET /users` | scoped | the caller, who sees only their own account | any caller listed every user |
| `POST /users` | owner | the user being activated | any caller activated any user |
| `GET /users/:id` | owner | that user | any caller |
| `PUT /users/:id` | owner | that user | any caller |
| `DELETE /users/:id` | owner | that user | any caller |
| `POST /users/:id/email` | owner | that user, with their current password | replaces `PUT /users/:id/email`, which applied the address in the body at once |
| `PUT /users/:id/username` | owner | that user | any caller |
| `POST /persons` | owner | a person account, for its own user | any caller, for any user |
| `GET /persons` | scoped | a person sees themself; a company sees its applicants | any caller listed every person |
| `GET /persons/:id` | owner | the person, or a company that received their application | any caller; the joined user carried the password hash |
| `PUT /persons/:id` | owner | the person | the person (a `user_id` in the body was applied) |
| `DELETE /persons/:id` | owner | the person | the person |
| `POST /persons/:id/competences` | owner | the person | the person |
| `DELETE /persons/:id/competences/:competenceId` | owner | the person | the person |
| `POST /persons/:id/work-experiences` | owner | the person | the person |
| `DELETE /persons/:id/work-experiences/:experienceId` | owner | the person | the person |
| `POST /persons/:id/education` | owner | the person | the person |
| `DELETE /persons/:id/education/:educationId` | owner | the person | the person |
| `GET /persons/:id/matching-vacancies` | owner | the person | the person |
| `GET /companies` | scoped | a company, which sees only itself | any caller listed every company |
| `POST /companies` | owner | a company account, for its own user | any caller, for any user |
| `GET /companies/:id` | owner | that company | any caller |
| `GET /companies/:id/vacancies` | owner | that company | any caller |
| `GET /companies/:id/statistics` | owner | that company | any caller |
| `GET /companies/:id/addresses` | owner | that company | any caller |
| `PUT /companies/:id` | owner | that company | any caller |
| `DELETE /companies/:id` | owner | that company | any caller |
| `PUT /companies/:id/status` | owner | that company | any caller |
| `GET /applications` | scoped | the applicant (their own) or the company (its vacancies') | any caller listed every application |
| `GET /applications/:id` | owner | the applicant or the vacancy's company | any caller |
| `POST /applications` | owner | the applicant | the applicant |
| `PUT /applications/:id` | owner | the vacancy's company (status only) or the applicant (resume, cover letter, withdraw) | any caller |
| `DELETE /applications/:id` | owner | the applicant | any caller |
| `GET /applicants/:applicantId/applications` | owner | the applicant; a company sees only those to its vacancies | any caller |
| `GET /vacancies` | scoped | a company its own; a person the published ones, without applications or scores | same scope, but a person received every application and match score |
| `GET /vacancies/published` | open | signed-in callers, without applications or scores | every application and match score included |
| `POST /vacancies` | company | company accounts, for themselves | same |
| `GET /vacancies/:id` | owner | the owning company; a person if published, without applications or scores | a person received every application and match score |
| `PUT /vacancies/reorder` | owner | the owning company | same |
| `PUT /vacancies/:id` | owner | the owning company | same |
| `DELETE /vacancies/:id` | owner | the owning company | same |
| `POST /vacancies/:id/publish` | owner | the owning company | same |
| `POST /vacancies/:id/close` | owner | the owning company | same |
| `GET /vacancies/:id/best-candidates` | owner | the owning company | same |
| `GET /vacancies/:id/best-candidate` | owner | the owning company | same |
| `GET /vacancies/:vacancyId/applications` | owner | the owning company | same |
| `GET /vacancies/:vacancyId/stats` | owner | the owning company | same |
| `GET /vacancies/:vacancyId/competence-requirements` | owner | the owning company | same |
| `PUT /vacancies/:vacancyId/competence-requirements` | owner | the owning company | same |
| `GET /competences` | open | signed-in callers | same |
| `GET /competences/:id` | open | signed-in callers | same |
| `POST /competences` | company | company accounts | same |
| `PUT /competences/:id` | company | company accounts | same |
| `DELETE /competences/:id` | company | company accounts | same |
| `GET /dashboard/stats` | company | company accounts, their own figures | a person received every company's figures |
| `GET /dashboard/recent-applications` | company | company accounts | a person received every applicant name |
| `GET /dashboard/top-vacancies` | company | company accounts | a person received every company's vacancies |
| `GET /dashboard/applications-by-status` | company | company accounts | a person received every company's figures |
| `GET /dashboard/monthly-applications` | company | company accounts | a person received every company's figures |
| `GET /recruitment-processes` | company | company accounts; `companyId` comes from the token | any caller, any `companyId` (stub data) |
| `GET /recruitment-processes/:id` | company | company accounts | any caller (stub data) |
| `GET /activities/recent` | company | company accounts; `companyId` comes from the token | any caller, any `companyId` (stub data) |
| `POST /matching/calculate/:personId/:vacancyId` | owner | the person (published or applied-to vacancy), or the owning company for an applicant | the person for any vacancy, or the owning company for any person |
| `POST /matching/recalculate/:matchId` | owner | the matched person or the vacancy's company | any caller |
| `GET /matching/vacancy/:vacancyId` | owner | the owning company | same |
| `GET /matching/person/:personId` | owner | the person | same |
| `GET /matching/vacancy/:vacancyId/best` | owner | the owning company | same |
| `POST /phones` | owner | the user named in the body | any caller, for any user |
| `GET /phones` | scoped | the caller's own phones | any caller listed every phone |
| `GET /phones/:id` | owner | the phone's user | any caller |
| `GET /phones/person/:personId` | owner | that user (the parameter is a user id) | any caller |
| `PUT /phones/:id` | owner | the phone's user | any caller |
| `PATCH /phones/:id/set-primary` | owner | the phone's user | any caller, unsetting any user's primary phone |
| `DELETE /phones/:id` | owner | the phone's user | any caller |
| `POST /addresses` | owner | the user named in the body | any caller, for any user |
| `GET /addresses` | scoped | the caller's own addresses | any caller listed every address |
| `GET /addresses/:id` | owner | the address's user | any caller |
| `PUT /addresses/:id` | owner | the address's user | any caller |
| `PATCH /addresses/:id/set-primary` | owner | the address's user | any caller |
| `DELETE /addresses/:id` | owner | the address's user | any caller |
| `GET /steps` | scoped | a company, its own steps | any caller listed every step |
| `GET /steps/:id` | owner | the owning company | any caller |
| `POST /steps` | owner | company accounts, with their own template | any caller, into any template |
| `PUT /steps/:id` | owner | the owning company | any caller |
| `DELETE /steps/:id` | owner | the owning company | any caller |
| `GET /steps/template/:templateId` | scoped | a company, its own steps of that template | any caller |
| `GET /process-templates` | scoped | a company, its own | a person listed every company's templates |
| `GET /process-templates/defaults` | scoped | a company, its own defaults | every company's defaults |
| `GET /process-templates/:id` | owner | the owning company | any caller |
| `POST /process-templates` | company | company accounts, for themselves | any caller |
| `PUT /process-templates/:id` | owner | the owning company | any caller |
| `DELETE /process-templates/:id` | owner | the owning company | any caller |
| `POST /process-templates/:id/duplicate` | owner | the owning company | any caller |
| `GET /vacancy-templates` | scoped | a company, its own | a person listed every company's templates |
| `GET /vacancy-templates/:id` | owner | the owning company | same |
| `POST /vacancy-templates` | company | company accounts, for themselves | same |
| `PUT /vacancy-templates/:id` | owner | the owning company | same |
| `DELETE /vacancy-templates/:id` | owner | the owning company | same |
| `GET /vacancy-templates/company/:companyId` | owner | that company | same |
| `GET /vacancy-templates/company/:companyId/default` | owner | that company | same |
| `PUT /vacancy-templates/:id/set-default` | owner | the owning company | same |
| `GET /roles` | inert | signed-in callers | same |
| `GET /roles/:id` | inert | signed-in callers | same |
| `POST /roles` | inert | signed-in callers | same |
| `PUT /roles/:id` | inert | signed-in callers | same |
| `DELETE /roles/:id` | inert | signed-in callers | same |

## Decisions on unclear cases (least privilege)

- A "received application" is any non-deleted application from the person to one of the company's
  vacancies, whatever its status. A calculated match alone gives the company no access to the profile.
- `/phones` and `/addresses` are owner-only. A company sees an applicant's contact data through
  `GET /persons/:id` and the application lists.
- Companies cannot read each other, and persons cannot read the company routes at all.
- A company changes only the status of an application; the applicant changes the resume and cover
  letter and may set the status to `withdrawn`. Only the applicant deletes an application.
- Recruitment routes return stub data with no owner, so they are limited to company accounts.
- Owner fields in update bodies (`id`, `userId`, `companyId` and their column names) are ignored.

## Not covered

- `/roles` and `PermissionGuard` are not wired: the handlers have undecorated parameters, so they read
  nothing from the request, and no role system decides access. `GET /roles` lists role names to any
  signed-in caller.
- A vacancy can be applied to whether or not it is published.
