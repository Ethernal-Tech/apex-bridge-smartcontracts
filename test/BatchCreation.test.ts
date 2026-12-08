import { loadFixture, setCode } from "@nomicfoundation/hardhat-toolbox/network-helpers";
import { expect } from "chai";
import { ethers } from "hardhat";
import { allowBitcoinInput, BatchType, deployBridgeFixture, installBitcoinPrecompileMock } from "./fixtures";

describe("Batch creation", function () {
  it("SignedBatch submition should return imediatelly if chain is not registered", async function () {
    await bridge.connect(validators[0]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[1]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[2]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[4]).submitClaims(validatorClaimsBRC);

    // wait for next timeout
    for (let i = 0; i < 8; i++) {
      await ethers.provider.send("evm_mine");
    }

    const signedBatch_UnregisteredChain = {
      id: 1,
      firstTxNonceId: 1,
      lastTxNonceId: 1,
      destinationChainId: 3, //unregistered chain
      signature: "0x7465737400000000000000000000000000000000000000000000000000000000",
      feeSignature: "0x7465737400000000000000000000000000000000000000000000000000000000",
      rawTransaction: "0x7465737400000000000000000000000000000000000000000000000000000000",
      batchType: BatchType.NORMAL,
      stakeSignature: "0x7465737400000000000000000000000000000000000000000000000000000000",
    };

    expect(await bridge.connect(validators[0]).submitSignedBatch(signedBatch_UnregisteredChain)).not.to.reverted; // submitSignedBatch should return for unregistered chain
  });

  it("SignedBatch submition should be reverted if not called by validator", async function () {
    await expect(bridge.connect(owner).submitSignedBatch(signedBatch)).to.be.revertedWithCustomError(
      bridge,
      "NotValidator"
    );
  });

  it("Should revert signedBatch submition if signature is not valid", async function () {
    await bridge.connect(validators[0]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[1]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[2]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[3]).submitClaims(validatorClaimsBRC);

    for (let i = 0; i < 5; i++) {
      await ethers.provider.send("evm_mine");
    }

    await setCode("0x0000000000000000000000000000000000002050", "0x60206000F3"); // should return false for precompile
    await expect(bridge.connect(validators[0]).submitSignedBatch(signedBatch)).to.be.revertedWithCustomError(
      bridge,
      "InvalidSignature"
    );
  });

  it("SignedBatch submition in SignedBatches SC should be reverted if not called by Bridge SC", async function () {
    await expect(
      signedBatches.connect(owner).submitSignedBatch(signedBatch, owner.address, 0)
    ).to.be.revertedWithCustomError(bridge, "NotBridge");
  });

  it("If SignedBatch submition id is not expected submission should be skipped", async function () {
    const encoded = ethers.solidityPacked(
      ["uint64", "uint64", "uint64", "uint8", "bytes", "uint8"],
      [
        signedBatch.id,
        signedBatch.firstTxNonceId,
        signedBatch.lastTxNonceId,
        signedBatch.destinationChainId,
        signedBatch.rawTransaction,
        signedBatch.batchType,
      ]
    );

    const hash = ethers.keccak256(encoded);

    const bridgeContract = await impersonateAsContractAndMintFunds(await bridge.getAddress());

    await signedBatches.connect(bridgeContract).submitSignedBatch(signedBatch, validators[0].address, 0);

    expect(await hasVotedSignedBatches(hash, validators[0].address)).to.equal(true);

    const temp_signedBatch = structuredClone(signedBatch);
    temp_signedBatch.id = 1000;

    const encodedFalse = ethers.solidityPacked(
      ["uint64", "uint64", "uint64", "uint8", "bytes", "bool"],
      [
        temp_signedBatch.id,
        temp_signedBatch.firstTxNonceId,
        temp_signedBatch.lastTxNonceId,
        temp_signedBatch.destinationChainId,
        temp_signedBatch.rawTransaction,
        temp_signedBatch.batchType,
      ]
    );

    const hashFalse = ethers.keccak256(encodedFalse);

    await signedBatches.connect(bridgeContract).submitSignedBatch(temp_signedBatch, validators[0].address, 0);

    expect(await hasVotedSignedBatches(hashFalse, validators[0])).to.equal(false);
  });

  it("SignedBatch submition should do nothing if shouldCreateBatch is false", async function () {
    const hash = ethers.solidityPackedKeccak256(
      ["uint64", "uint64", "uint64", "uint8", "bytes", "bool"],
      [
        signedBatch.id,
        signedBatch.firstTxNonceId,
        signedBatch.lastTxNonceId,
        signedBatch.destinationChainId,
        signedBatch.rawTransaction,
        false,
      ]
    );

    await bridge.connect(validators[0]).submitSignedBatch(signedBatch);

    // const validatorIndex = Number(await validatorsc.getValidatorIndex(validators[0])) - 1;

    expect(await hasVotedClaims(hash, validators[0])).to.equal(false);
  });

  it("getNextBatchId should return 0 if there are no confirmed claims", async function () {
    await bridge.connect(validators[0]).submitClaims(validatorClaimsBRC);

    expect(await bridge.getNextBatchId(validatorClaimsBRC.bridgingRequestClaims[0].destinationChainId)).to.equal(0);

    // wait for next timeout
    for (let i = 0; i < 10; i++) {
      await ethers.provider.send("evm_mine");
    }

    expect(await bridge.getNextBatchId(validatorClaimsBRC.bridgingRequestClaims[0].destinationChainId)).to.equal(0);
  });

  it("getNextBatchId should return correct id if there are enough confirmed claims", async function () {
    const validatorClaimsBRC2 = {
      ...validatorClaimsBRC,
      bridgingRequestClaims: [
        {
          ...validatorClaimsBRC.bridgingRequestClaims[0],
          observedTransactionHash: "0x7465737900000000000000000000000000000000000000000000000000000000",
        },
      ],
    };

    await bridge.connect(validators[0]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[1]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[2]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[3]).submitClaims(validatorClaimsBRC);

    await bridge.connect(validators[0]).submitClaims(validatorClaimsBRC2);
    await bridge.connect(validators[1]).submitClaims(validatorClaimsBRC2);
    await bridge.connect(validators[2]).submitClaims(validatorClaimsBRC2);
    await bridge.connect(validators[3]).submitClaims(validatorClaimsBRC2);

    for (let i = 0; i < 5; i++) {
      await ethers.provider.send("evm_mine");
    }

    expect(await bridge.getNextBatchId(validatorClaimsBRC.bridgingRequestClaims[0].destinationChainId)).to.equal(1);
  });

  it("getNextBatchId should return correct id if there is timeout", async function () {
    await bridge.connect(validators[0]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[1]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[2]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[3]).submitClaims(validatorClaimsBRC);

    // wait for timeout
    for (let i = 0; i < 7; i++) {
      await ethers.provider.send("evm_mine");
    }

    expect(await bridge.getNextBatchId(validatorClaimsBRC.bridgingRequestClaims[0].destinationChainId)).to.equal(1);
  });

  it("Should not create if current batch block is not -1", async function () {
    await bridge.connect(validators[0]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[1]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[2]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[4]).submitClaims(validatorClaimsBRC);

    // wait for next timeout
    for (let i = 0; i < 8; i++) {
      await ethers.provider.send("evm_mine");
    }

    await bridge.connect(validators[4]).submitSignedBatch(signedBatch);
    await bridge.connect(validators[1]).submitSignedBatch(signedBatch);
    await bridge.connect(validators[2]).submitSignedBatch(signedBatch);

    await bridge.connect(validators[1]).submitSignedBatch(signedBatch); // resubmit

    const confBatchNothing = await claimsHelper
      .connect(validators[0])
      .getConfirmedSignedBatchData(signedBatch.destinationChainId, signedBatch.id);
    expect(confBatchNothing.firstTxNonceId + confBatchNothing.lastTxNonceId).to.equal(0);

    // consensus
    await bridge.connect(validators[3]).submitSignedBatch(signedBatch);

    expect(await claims.shouldCreateBatch(signedBatch.destinationChainId)).to.equal(false);

    const confBatch = await bridge.connect(validators[1]).getConfirmedBatch(signedBatch.destinationChainId);
    expect(confBatch.bitmap).to.equal(30);
  });

  it("Should not create ConfirmedBatch if not called by Validator", async function () {
    await bridge.connect(validators[0]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[1]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[2]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[4]).submitClaims(validatorClaimsBRC);

    // wait for next timeout
    for (let i = 0; i < 8; i++) {
      await ethers.provider.send("evm_mine");
    }

    await expect(bridge.connect(owner).submitSignedBatchEVM(signedBatch)).to.be.revertedWithCustomError(
      bridge,
      "NotValidator"
    );
  });

  it("Should create ConfirmedBatch if there are enough votes", async function () {
    await bridge.connect(validators[0]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[1]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[2]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[4]).submitClaims(validatorClaimsBRC);

    // wait for next timeout
    for (let i = 0; i < 8; i++) {
      await ethers.provider.send("evm_mine");
    }

    await bridge.connect(validators[0]).submitSignedBatchEVM(signedBatch);
    await bridge.connect(validators[1]).submitSignedBatchEVM(signedBatch);
    await bridge.connect(validators[2]).submitSignedBatchEVM(signedBatch);
    await bridge.connect(validators[3]).submitSignedBatchEVM(signedBatch);

    expect(
      (await bridge.connect(validators[0]).getConfirmedBatch(signedBatch.destinationChainId)).rawTransaction
    ).to.equal(signedBatch.rawTransaction);
    expect(
      (await bridge.connect(validators[0]).getConfirmedBatch(signedBatch.destinationChainId)).signatures.length
    ).to.equal(4);

    const confirmedBatch = await bridge.connect(validators[0]).getConfirmedBatch(signedBatch.destinationChainId);
    expect(confirmedBatch.signatures[0]).to.deep.equal(signedBatch.signature);
    expect(confirmedBatch.signatures[1]).to.deep.equal(signedBatch.signature);
    expect(confirmedBatch.signatures[2]).to.deep.equal(signedBatch.signature);
    expect(confirmedBatch.signatures[3]).to.deep.equal(signedBatch.signature);
    expect(confirmedBatch.feeSignatures[2]).to.deep.equal(signedBatch.feeSignature);

    expect(await bridge.connect(validators[0]).getRawTransactionFromLastBatch(signedBatch.destinationChainId)).to.equal(
      signedBatch.rawTransaction
    );
  });

  it("submitSignedBatchSolana should be reverted if not called by validator", async function () {
    await expect(bridge.connect(owner).submitSignedBatchSolana(signedBatch)).to.be.revertedWithCustomError(
      bridge,
      "NotValidator"
    );
  });

  it("Should revert signedBatchSolana submition if signature is not valid", async function () {
    const solanaClaimsBRC = structuredClone(validatorClaimsBRC);
    solanaClaimsBRC.bridgingRequestClaims[0].destinationChainId = chain3.id;

    await bridge.connect(validators[0]).submitClaims(solanaClaimsBRC);
    await bridge.connect(validators[1]).submitClaims(solanaClaimsBRC);
    await bridge.connect(validators[2]).submitClaims(solanaClaimsBRC);
    await bridge.connect(validators[3]).submitClaims(solanaClaimsBRC);

    for (let i = 0; i < 5; i++) {
      await ethers.provider.send("evm_mine");
    }

    const solanaBatch = structuredClone(signedBatch);
    solanaBatch.destinationChainId = chain3.id;

    await setCode("0x0000000000000000000000000000000000002070", "0x60206000F3");
    await expect(bridge.connect(validators[0]).submitSignedBatchSolana(solanaBatch)).to.be.revertedWithCustomError(
      bridge,
      "InvalidSignature"
    );
  });

  it("Should create ConfirmedBatch for Solana if there are enough votes", async function () {
    const solanaClaimsBRC = structuredClone(validatorClaimsBRC);
    solanaClaimsBRC.bridgingRequestClaims[0].destinationChainId = chain3.id;

    await bridge.connect(validators[0]).submitClaims(solanaClaimsBRC);
    await bridge.connect(validators[1]).submitClaims(solanaClaimsBRC);
    await bridge.connect(validators[2]).submitClaims(solanaClaimsBRC);
    await bridge.connect(validators[4]).submitClaims(solanaClaimsBRC);

    for (let i = 0; i < 8; i++) {
      await ethers.provider.send("evm_mine");
    }

    const solanaBatch = structuredClone(signedBatch);
    solanaBatch.destinationChainId = chain3.id;

    await bridge.connect(validators[0]).submitSignedBatchSolana(solanaBatch);
    await bridge.connect(validators[1]).submitSignedBatchSolana(solanaBatch);
    await bridge.connect(validators[2]).submitSignedBatchSolana(solanaBatch);
    await bridge.connect(validators[3]).submitSignedBatchSolana(solanaBatch);

    expect(
      (await bridge.connect(validators[0]).getConfirmedBatch(solanaBatch.destinationChainId)).rawTransaction
    ).to.equal(solanaBatch.rawTransaction);
    expect(
      (await bridge.connect(validators[0]).getConfirmedBatch(solanaBatch.destinationChainId)).signatures.length
    ).to.equal(4);
  });

  describe("Bitcoin", function () {
    // compact batch record (opaque for the contract) and BitcoinKeyWitness-like blobs: key (32) || count || entries
    const record = "0x01" + "ab".repeat(120);
    // the witness embeds the registered key of the validator (fixture keys: payment 4i, fee 4i + 1)
    const witness = (key: bigint, count: number) =>
      ethers.toBeHex(key, 32) + count.toString(16).padStart(2, "0") + "cd".repeat(66 * count);

    const paymentWitness = (i: number) => witness(4n * BigInt(i), 2);
    const feeWitness = (i: number) => witness(4n * BigInt(i) + 1n, 2);

    let mock: any;
    let btcBatch: any;

    async function allowValidator(i: number, pay = paymentWitness(i), fee = feeWitness(i)) {
      const key = validatorAddressChainData[i].data.key;
      await allowBitcoinInput(mock, btcBatch.rawTransaction, pay, key[0], true);
      await allowBitcoinInput(mock, btcBatch.rawTransaction, fee, key[1], true);
    }

    function batchFor(i: number) {
      return { ...btcBatch, signature: paymentWitness(i), feeSignature: feeWitness(i), stakeSignature: "0x" };
    }

    async function prepareBitcoinBatch() {
      await bridge.connect(owner).registerChain(chain4, 100, 100, validatorAddressChainDataBitcoin);

      const btcClaims = structuredClone(validatorClaimsBRC);
      btcClaims.bridgingRequestClaims[0].destinationChainId = chain4.id;
      for (const i of [0, 1, 2, 4]) {
        await bridge.connect(validators[i]).submitClaims(btcClaims);
      }
      for (let i = 0; i < 8; i++) {
        await ethers.provider.send("evm_mine");
      }

      btcBatch = { ...signedBatch, destinationChainId: chain4.id, rawTransaction: record };
      mock = await installBitcoinPrecompileMock(true);
    }

    it("submitSignedBatchBitcoin should be reverted if not called by validator", async function () {
      await expect(bridge.connect(owner).submitSignedBatchBitcoin(signedBatch)).to.be.revertedWithCustomError(
        bridge,
        "NotValidator"
      );
    });

    it("Should create ConfirmedBatch for Bitcoin if there are enough valid votes", async function () {
      await prepareBitcoinBatch();
      for (let i = 0; i < 4; i++) {
        await allowValidator(i);
      }

      for (let i = 0; i < 4; i++) {
        await bridge.connect(validators[i]).submitSignedBatchBitcoin(batchFor(i));
      }

      const confirmed = await bridge.getConfirmedBatch(chain4.id);
      expect(confirmed.rawTransaction).to.equal(record);
      expect(confirmed.signatures.length).to.equal(4);
      expect(confirmed.feeSignatures.length).to.equal(4);
      expect(confirmed.signatures[1]).to.equal(paymentWitness(1));
      expect(confirmed.feeSignatures[1]).to.equal(feeWitness(1));
    });

    it("Should revert submitSignedBatchBitcoin if the destination chain is not a Bitcoin chain", async function () {
      await prepareBitcoinBatch();
      await allowValidator(0);

      // chain1 is a registered Cardano chain which has a batch ready
      const cardanoClaims = structuredClone(validatorClaimsBRC);
      cardanoClaims.bridgingRequestClaims[0].sourceChainId = chain2.id;
      cardanoClaims.bridgingRequestClaims[0].destinationChainId = chain1.id;
      for (const i of [0, 1, 2, 4]) {
        await bridge.connect(validators[i]).submitClaims(cardanoClaims);
      }
      for (let i = 0; i < 12; i++) {
        await ethers.provider.send("evm_mine");
      }
      expect(await claims.shouldCreateBatch(chain1.id)).to.be.true;

      await expect(
        bridge.connect(validators[0]).submitSignedBatchBitcoin({ ...batchFor(0), destinationChainId: chain1.id })
      )
        .to.be.revertedWithCustomError(bridge, "InvalidData")
        .withArgs("chainType");
    });

    it("submitSignedBatchBitcoin should return early for an unregistered chain", async function () {
      await prepareBitcoinBatch();

      await bridge.connect(validators[0]).submitSignedBatchBitcoin({ ...batchFor(0), destinationChainId: 9 });
      expect((await bridge.getConfirmedBatch(9)).id).to.equal(0);
    });

    it("Should revert Bitcoin batch if stakeSignature is not empty", async function () {
      await prepareBitcoinBatch();
      await allowValidator(0);

      await expect(
        bridge.connect(validators[0]).submitSignedBatchBitcoin({ ...batchFor(0), stakeSignature: "0x01" })
      )
        .to.be.revertedWithCustomError(bridge, "InvalidData")
        .withArgs("stakeSignature");
    });

    it("Should revert Bitcoin batch if stakeSignature is large", async function () {
      await prepareBitcoinBatch();
      await allowValidator(0);

      await expect(
        bridge
          .connect(validators[0])
          .submitSignedBatchBitcoin({ ...batchFor(0), stakeSignature: "0x" + "00".repeat(12000) })
      )
        .to.be.revertedWithCustomError(bridge, "InvalidData")
        .withArgs("stakeSignature");
    });

    it("Should revert Bitcoin batch if the precompile rejects witnesses that carry the right keys", async function () {
      await prepareBitcoinBatch();
      await allowValidator(0);

      // same embedded keys, different content: not allowed by the strict mock
      const forged = { ...batchFor(0), signature: paymentWitness(0).slice(0, -2) + "ee" };
      await expect(bridge.connect(validators[0]).submitSignedBatchBitcoin(forged)).to.be.revertedWithCustomError(
        bridge,
        "InvalidSignature"
      );
      const forgedFee = { ...batchFor(0), feeSignature: feeWitness(0).slice(0, -2) + "ee" };
      await expect(bridge.connect(validators[0]).submitSignedBatchBitcoin(forgedFee)).to.be.revertedWithCustomError(
        bridge,
        "InvalidSignature"
      );
    });

    it("Should revert Bitcoin batch if payment witness is invalid", async function () {
      await prepareBitcoinBatch();
      await allowValidator(0, paymentWitness(5), feeWitness(0));

      await expect(
        bridge.connect(validators[0]).submitSignedBatchBitcoin(batchFor(0))
      ).to.be.revertedWithCustomError(bridge, "InvalidSignature");
    });

    it("Should revert Bitcoin batch if fee witness is invalid", async function () {
      await prepareBitcoinBatch();
      await allowValidator(0, paymentWitness(0), feeWitness(5));

      await expect(
        bridge.connect(validators[0]).submitSignedBatchBitcoin(batchFor(0))
      ).to.be.revertedWithCustomError(bridge, "InvalidSignature");
    });

    it("Should revert Bitcoin batch if payment and fee witnesses are swapped", async function () {
      await prepareBitcoinBatch();
      await allowValidator(0);

      const swapped = { ...batchFor(0), signature: feeWitness(0), feeSignature: paymentWitness(0) };
      await expect(bridge.connect(validators[0]).submitSignedBatchBitcoin(swapped)).to.be.revertedWithCustomError(
        bridge,
        "InvalidSignature"
      );
    });

    it("Should revert Bitcoin batch if witnesses belong to another validator", async function () {
      await prepareBitcoinBatch();
      await allowValidator(0);
      await allowValidator(1);

      await expect(
        bridge.connect(validators[0]).submitSignedBatchBitcoin(batchFor(1))
      ).to.be.revertedWithCustomError(bridge, "InvalidSignature");
    });

    it("Should revert Bitcoin batch if the batch record differs from the signed one", async function () {
      await prepareBitcoinBatch();
      await allowValidator(0);

      const tampered = { ...batchFor(0), rawTransaction: record + "00" };
      await expect(
        bridge.connect(validators[0]).submitSignedBatchBitcoin(tampered)
      ).to.be.revertedWithCustomError(bridge, "InvalidSignature");
    });

    it("Should revert Bitcoin batch if a witness has more than 80 signatures, even if the precompile accepts", async function () {
      await prepareBitcoinBatch();
      await installBitcoinPrecompileMock(false);

      await expect(
        bridge.connect(validators[0]).submitSignedBatchBitcoin({ ...batchFor(0), signature: witness(0n, 81) })
      ).to.be.revertedWithCustomError(bridge, "InvalidSignature");

      await bridge.connect(validators[0]).submitSignedBatchBitcoin({ ...batchFor(0), signature: witness(0n, 80) });
    });
  });

  it("SignedBatch submition in SignedBatches SC should be reverted for invalid chainType", async function () {
    const bridgeContract = await impersonateAsContractAndMintFunds(await bridge.getAddress());

    await expect(
      signedBatches.connect(bridgeContract).submitSignedBatch(signedBatch, validators[0].address, 4)
    ).to.be.revertedWithCustomError(bridge, "InvalidData").withArgs("chainType");
  });

  it("Should create and execute batch after transactions are confirmed", async function () {
    const _destinationChain = validatorClaimsBRC.bridgingRequestClaims[0].destinationChainId;

    await expect(bridge.connect(validators[0]).getConfirmedTransactions(_destinationChain))
      .to.be.revertedWithCustomError(bridge, "CanNotCreateBatchYet")
      .withArgs(_destinationChain);

    await bridge.connect(validators[0]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[1]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[2]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[3]).submitClaims(validatorClaimsBRC);

    //every await in this describe is one block, so we need to wait 2 blocks to timeout (current timeout is 5 blocks)
    for (let i = 0; i < 7; i++) {
      await ethers.provider.send("evm_mine");
    }

    const confirmedTxs = await bridge.connect(validators[0]).getConfirmedTransactions(_destinationChain);
    expect(confirmedTxs.length).to.equal(1);

    expect(await bridge.shouldCreateBatch(_destinationChain)).to.be.true;

    await bridge.connect(validators[0]).submitSignedBatch(signedBatch);
    await bridge.connect(validators[1]).submitSignedBatch(signedBatch);
    await bridge.connect(validators[2]).submitSignedBatch(signedBatch);
    await bridge.connect(validators[3]).submitSignedBatch(signedBatch);

    await bridge.connect(validators[0]).submitClaims(validatorClaimsBEC);
    await bridge.connect(validators[1]).submitClaims(validatorClaimsBEC);
    await bridge.connect(validators[2]).submitClaims(validatorClaimsBEC);
    await bridge.connect(validators[3]).submitClaims(validatorClaimsBEC);

    await expect(bridge.connect(validators[0]).getConfirmedTransactions(_destinationChain))
      .to.revertedWithCustomError(bridge, "CanNotCreateBatchYet")
      .withArgs(_destinationChain);
  });

  it("Should return appropriate token amount for signed batch", async function () {
    await bridge.connect(validators[0]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[1]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[2]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[4]).submitClaims(validatorClaimsBRC);

    // wait for next timeout
    for (let i = 0; i < 8; i++) {
      await ethers.provider.send("evm_mine");
    }

    await bridge.connect(validators[0]).submitSignedBatch(signedBatch);
    await bridge.connect(validators[1]).submitSignedBatch(signedBatch);
    await bridge.connect(validators[2]).submitSignedBatch(signedBatch);
    await bridge.connect(validators[3]).submitSignedBatch(signedBatch);

    const tokenAmountDestination = await chainTokens.chainTokenQuantity(signedBatch.destinationChainId);
    const tokenWrappedAmountDestination = await chainTokens.chainWrappedTokenQuantity(signedBatch.destinationChainId);

    let sumAmount = 0;
    let sumWrappedAmount = 0;
    for (let i = 0; i < validatorClaimsBRC.bridgingRequestClaims[0].receivers.length; i++) {
      sumAmount += validatorClaimsBRC.bridgingRequestClaims[0].receivers[i].amount;
      sumWrappedAmount += validatorClaimsBRC.bridgingRequestClaims[0].receivers[i].amountWrapped;
    }

    expect(100 - sumAmount).to.equal(tokenAmountDestination);
    expect(100 - sumWrappedAmount).to.equal(tokenWrappedAmountDestination);
  });

  it("Should delete multisigSignatures and feePayerMultisigSignatures for confirmed signed batches", async function () {
    await bridge.connect(validators[0]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[1]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[2]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[4]).submitClaims(validatorClaimsBRC);

    // wait for next timeout
    for (let i = 0; i < 8; i++) {
      await ethers.provider.send("evm_mine");
    }

    await bridge.connect(validators[0]).submitSignedBatch(signedBatch);
    await bridge.connect(validators[1]).submitSignedBatch(signedBatch);
    await bridge.connect(validators[2]).submitSignedBatch(signedBatch);

    const encoded = ethers.solidityPacked(
      ["uint64", "uint64", "uint64", "uint8", "bytes", "uint8"],
      [
        signedBatch.id,
        signedBatch.firstTxNonceId,
        signedBatch.lastTxNonceId,
        signedBatch.destinationChainId,
        signedBatch.rawTransaction,
        BatchType.NORMAL,
      ]
    );

    const hash = ethers.keccak256(encoded);

    var numberOfSignatures = await signedBatches.getNumberOfSignatures(hash);

    expect(numberOfSignatures).to.equal(3);

    await bridge.connect(validators[3]).submitSignedBatch(signedBatch);

    numberOfSignatures = await signedBatches.getNumberOfSignatures(hash);

    expect(numberOfSignatures).to.equal(0);
  });

  it("Should not update nextTimeoutBlock when it is a consolidation batch", async function () {
    const _destinationChain = validatorClaimsBRC.bridgingRequestClaims[0].destinationChainId;

    const signedBatchConsolidation = structuredClone(signedBatch);
    signedBatchConsolidation.batchType = BatchType.CONSOLIDATION;
    signedBatchConsolidation.firstTxNonceId = 0;
    signedBatchConsolidation.lastTxNonceId = 0;

    await bridge.connect(validators[0]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[1]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[2]).submitClaims(validatorClaimsBRC);
    await bridge.connect(validators[3]).submitClaims(validatorClaimsBRC);

    await bridge.connect(validators[0]).submitSignedBatch(signedBatchConsolidation);
    await bridge.connect(validators[1]).submitSignedBatch(signedBatchConsolidation);
    await bridge.connect(validators[2]).submitSignedBatch(signedBatchConsolidation);
    await bridge.connect(validators[3]).submitSignedBatch(signedBatchConsolidation);

    await bridge.connect(validators[0]).submitClaims(validatorClaimsBEC);
    await bridge.connect(validators[1]).submitClaims(validatorClaimsBEC);
    await bridge.connect(validators[2]).submitClaims(validatorClaimsBEC);
    await bridge.connect(validators[3]).submitClaims(validatorClaimsBEC);

    const nextBatchBlock = await claims.nextTimeoutBlock(_destinationChain);
    const currentBlock = await ethers.provider.getBlockNumber();

    expect(nextBatchBlock).to.lessThan(currentBlock + 1);
  });

  async function impersonateAsContractAndMintFunds(contractAddress: string) {
    const hre = require("hardhat");
    const address = await contractAddress.toLowerCase();
    // impersonate as an contract on specified address
    await hre.network.provider.request({
      method: "hardhat_impersonateAccount",
      params: [address],
    });

    const signer = await ethers.getSigner(address);
    // minting 100000000000000000000 tokens to signer
    await ethers.provider.send("hardhat_setBalance", [signer.address, "0x56BC75E2D63100000"]);

    return signer;
  }

  let bridge: any;
  let claimsHelper: any;
  let claims: any;
  let chainTokens: any;
  let signedBatches: any;
  let validatorsc: any;
  let owner: any;
  let chain1: any;
  let chain2: any;
  let chain3: any;
  let chain4: any;
  let validatorClaimsBRC: any;
  let validatorClaimsBEC: any;
  let signedBatch: any;
  let validatorAddressChainData: any;
  let validatorAddressChainDataBitcoin: any;
  let validators: any;

  beforeEach(async function () {
    const fixture = await loadFixture(deployBridgeFixture);

    bridge = fixture.bridge;
    claimsHelper = fixture.claimsHelper;
    claims = fixture.claims;
    chainTokens = fixture.chainTokens;
    signedBatches = fixture.signedBatches;
    validatorsc = fixture.validatorsc;
    owner = fixture.owner;
    chain1 = fixture.chain1;
    chain2 = fixture.chain2;
    chain3 = fixture.chain3;
    chain4 = fixture.chain4;
    validatorClaimsBRC = fixture.validatorClaimsBRC;
    validatorClaimsBEC = fixture.validatorClaimsBEC;
    signedBatch = fixture.signedBatch;
    validatorAddressChainData = fixture.validatorAddressChainData;
    validatorAddressChainDataBitcoin = fixture.validatorAddressChainDataBitcoin;
    validators = fixture.validators;

    // Register chains
    await bridge.connect(owner).registerChain(chain1, 100, 100, validatorAddressChainData);
    await bridge.connect(owner).registerChain(chain2, 100, 100, validatorAddressChainData);
    await bridge.connect(owner).registerChain(chain3, 100, 100, validatorAddressChainData);
  });

  async function hasVotedClaims(hash: string, _addr: string): Promise<boolean> {
    // bitmap(...) returns bigint in ethers v6
    const validatorIndex = ((await validatorsc.getValidatorIndex(_addr)) as bigint) - 1n;
    const bitmap = (await claimsHelper.bitmap(hash)) as bigint;

    return (bitmap & (1n << BigInt(validatorIndex))) !== 0n;
  }

  async function hasVotedSignedBatches(hash: string, addr: string): Promise<boolean> {
    // 1) get validator index exactly like contract does
    const validatorIdxRaw: bigint | number = await validatorsc.getValidatorIndex(addr);

    const validatorIdx = BigInt(validatorIdxRaw); // convert to bigint

    if (validatorIdx === 0n) {
      return false; // not validator, same as Solidity
    }

    const bitmap = await signedBatches.votes(hash); // returns bigint directly now

    const bit = 1n << (validatorIdx - 1n);
    return (bitmap & bit) !== 0n;
  }
});
