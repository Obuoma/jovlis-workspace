# ADR 0005: Curriculum content stays out of the public repository

Status: Accepted

**Decision.** `jovlis-workspace` is public, so curriculum JSON, lesson titles and generated import SQL are not committed. The repository holds only the validator and the generator. The data lives in the private project files and the database. The offline mock uses placeholder lesson titles.
