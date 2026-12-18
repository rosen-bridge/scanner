# @rosen-bridge/decred-scanner

## Table of contents

- [Introduction](#introduction)
- [Installation](#installation)

## Introduction

A Decred blockchain scanner package supporting `dcrd` JSON-RPC (`DecredRpcScanner` / `DecredRpcNetwork`) and native `dcrdata` REST (`DecredDcrdataScanner` / `DecredDcrdataNetwork`) connectors. Both connectors implement approval-bound bridge-block semantics so regular-tree transactions of block `h` are emitted only when block `h + 1` approves them (`votebits & 1 === 1`) and any replacement of the voting block triggers a fork rollback.

## Installation

npm:

```sh
npm i @rosen-bridge/decred-scanner
```

yarn:

```sh
yarn add @rosen-bridge/decred-scanner
```
