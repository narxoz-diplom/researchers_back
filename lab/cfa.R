# Confirmatory factor analysis by lavaan. Reads in.json and data.csv, writes out.json.
suppressWarnings(suppressMessages({ library(jsonlite); library(lavaan) }))
input <- fromJSON("in.json", simplifyMatrix = FALSE)
d <- read.csv("data.csv")
model <- paste(sapply(seq_along(input$items), function(i)
  paste0("F", i, " =~ ", paste0("x", input$items[[i]], collapse = " + "))), collapse = "\n")
ordered <- isTRUE(input$ordered)
fit <- if (ordered) cfa(model, d, ordered = names(d), estimator = "WLSMV", std.lv = TRUE) else
  cfa(model, d, estimator = "MLR", std.lv = TRUE)
out <- list(version = as.character(packageVersion("lavaan")), converged = lavInspect(fit, "converged"))
if (out$converged) {
  # Residual variances below zero or correlations above one: the numbers are not to be trusted.
  out$proper <- suppressWarnings(lavInspect(fit, "post.check"))
  m <- fitMeasures(fit)
  pick <- function(name) { scaled <- paste0(name, ".scaled"); robust <- paste0(name, ".robust")
    v <- if (name %in% c("chisq", "df", "pvalue")) m[scaled] else if (robust %in% names(m) && !is.na(m[robust])) m[robust] else m[paste0(name, ".scaled")]
    if (is.na(v)) v <- m[name]
    unname(as.numeric(v)) }
  names_fit <- c("chisq", "df", "pvalue", "cfi", "tli", "rmsea", "rmsea.ci.lower", "rmsea.ci.upper")
  out$fit <- as.list(setNames(sapply(names_fit, pick), gsub(".", "_", names_fit, fixed = TRUE)))
  out$fit$srmr <- unname(as.numeric(m["srmr"]))
  if (!ordered) { out$fit$aic <- unname(as.numeric(m["aic"])); out$fit$bic <- unname(as.numeric(m["bic"])) }
  s <- standardizedSolution(fit)
  out$loadings <- s[s$op == "=~", c("lhs", "rhs", "est.std", "se", "z", "pvalue", "ci.lower", "ci.upper")]
  out$factors <- s[s$op == "~~" & s$lhs != s$rhs & grepl("^F", s$lhs), c("lhs", "rhs", "est.std", "pvalue")]
  mi <- tryCatch(modificationIndices(fit, sort. = TRUE, maximum.number = 8), error = function(e) NULL)
  if (!is.null(mi)) out$modify <- mi[mi$mi > 10, c("lhs", "op", "rhs", "mi")]
}
write_json(out, "out.json", auto_unbox = TRUE, digits = 8, na = "null", dataframe = "rows")
