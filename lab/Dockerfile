# The calculation server of Data Analysis Lab: Python and R, no internet, nothing kept.
FROM python:3.14-slim-trixie AS lab
RUN apt-get update \
 && apt-get install -y --no-install-recommends r-base-core r-cran-jsonlite r-cran-lavaan r-cran-psych fonts-dejavu-core \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /lab
COPY requirements.txt .
RUN pip install --no-cache-dir --only-binary=:all: -r requirements.txt
COPY *.py cfa.R ./
RUN MPLCONFIGDIR=/lab/fonts python -B -c "import matplotlib.font_manager"

# The formulas against R and the sandbox against hostile code. No pass, no image.
FROM lab AS test
RUN pip install --no-cache-dir pytest==9.2.0
COPY tests tests
RUN python -B -m pytest -q -p no:cacheprovider tests && touch /passed

FROM lab
COPY --from=test /passed /passed
ENV LAB_FOLDER=/jobs PYTHONUNBUFFERED=1
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["python", "-I", "-c", "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/health', timeout=4)"]
CMD ["python", "-I", "-B", "server.py"]
