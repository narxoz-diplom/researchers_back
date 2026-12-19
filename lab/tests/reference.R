# Makes reference.json: the same calculations by R's own packages. Run it again only when the sample files change.
library(jsonlite); library(psych); library(plm); library(lavaan); library(seminr)
q <- read.csv("scales.csv"); p <- read.csv("panel.csv"); Q <- q[1:8]; out <- list()
w <- t.test(y ~ sex, q); out$ttest <- c(w$statistic, w$parameter, w$p.value, w$conf.int)
q$part <- factor(rep(1:3, 80)); a <- summary(aov(y ~ part * sex, q, contrasts = list(part = "contr.sum", sex = "contr.sum")))
m <- lm(y ~ part * sex, q, contrasts = list(part = "contr.sum", sex = "contr.sum")); d <- drop1(m, . ~ ., test = "F"); out$anova2 <- d$`F value`[2:4]
o <- oneway.test(y ~ part, q, var.equal = TRUE); out$anova <- c(o$statistic, o$p.value)
chi <- chisq.test(table(q$ok, q$sex), correct = FALSE); out$chi <- c(chi$statistic, chi$p.value)
out$fisher <- fisher.test(table(q$ok, q$sex))$p.value
out$mw <- wilcox.test(y ~ sex, q, exact = FALSE)$p.value
out$kruskal <- unname(kruskal.test(y ~ part, q)$statistic); out$friedman <- unname(friedman.test(as.matrix(Q[1:3]))$statistic)
out$wilcoxon <- wilcox.test(q$q1, q$q2, paired = TRUE, exact = FALSE, correct = FALSE)$p.value
out$spearman <- cor(q$q1, q$q5, method = "spearman")
out$lm <- unname(coef(lm(y ~ q1 + q5 + sex, q))); out$logit <- unname(coef(glm(ok == "yes" ~ q1 + q5 + sex, binomial, q)))
x <- psych::alpha(Q[1:4]); out$alpha <- x$total$raw_alpha; out$drop <- x$item.stats$r.drop; out$omega <- omega(Q[1:4], 1, plot = FALSE)$omega.tot
out$kmo <- KMO(Q)$MSA; out$bartlett <- cortest.bartlett(Q)$chisq
f <- fa(Q, 2, rotate = "oblimin", fm = "minres"); out$efa <- sort(abs(unclass(f$loadings)), decreasing = TRUE)[1:8]; out$phi <- abs(f$Phi[1, 2])
w <- plm(y ~ x1 + x2, p, index = c("id", "yr"), model = "within"); out$within <- unname(coef(w))
out$within_se <- unname(sqrt(diag(vcovHC(w, type = "sss", cluster = "group")))); out$pool_f <- unname(pFtest(w, plm(y ~ x1 + x2, p, index = c("id", "yr"), model = "pooling"))$statistic)
out$lm_test <- unname(plmtest(y ~ x1 + x2, p, index = c("id", "yr"), type = "bp")$statistic)
mm <- constructs(composite("A", multi_items("q", 1:4)), composite("B", multi_items("q", 5:8)), composite("Y", single_item("y")), interaction_term("A", "B", method = two_stage))
sm <- relationships(paths("A", c("B", "Y")), paths("B", "Y"), paths("A*B", "Y")); s <- estimate_pls(q, mm, sm); u <- summary(s)
out$pls <- c(s$path_coef["A", "B"], s$path_coef["A", "Y"], s$path_coef["B", "Y"], s$path_coef["A*B", "Y"])
out$pls_rel <- as.numeric(u$reliability["A", ]); out$htmt <- as.numeric(u$validity$htmt["B", "A"])
write_json(out, "reference.json", auto_unbox = TRUE, digits = 8)
